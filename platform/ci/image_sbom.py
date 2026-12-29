"""CycloneDX 1.6 JSON SBOM for one built image, converted from the #92 inventory (#1286).

Input: the `inventory.json` and `image-binding.json` that `container_inventory.py` writes from the image's OCI
layout. Every blob in that layout was bound by digest before it was read, so the SBOM describes the bytes of the
image whose manifest digest it names, not a tag. Converting reuses that binding instead of adding a second,
unpinned generator.

The SBOM is bound to the image and the source. `metadata.component` is the image, with its manifest digest as the
version and a SHA-256 hash. `gefi:*` properties carry the manifest, config and rootfs digests and the source
revision. Each package becomes a component with a purl: Debian or Ubuntu `pkg:deb/<distribution>`, Python `pkg:pypi`, Node
`pkg:npm`. The first-party context is a `gefi:first-party` component at the source revision. No licence is
stated, because choosing a licence expression is a licence decision (#92).

`validate()` checks the document against the CycloneDX 1.6 JSON schema. The schema is vendored from
CycloneDX/specification tag 1.6.1 under `schemas/cyclonedx/` and pinned by SHA-256 in `SCHEMA_SHA256`. A schema
file that does not match its pin refuses validation.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import uuid

SCHEMAS = Path(__file__).resolve().parent/"schemas"/"cyclonedx"
SCHEMA_SHA256 = {
    "bom-1.6.schema.json": "efc54d749e32a6e16abd19394b80b4c67d846e12c782e04505130375f94ea541",
    "spdx.schema.json": "c41917196639055e9f9670811bac23ef777732144f3ff5a2f39686f61580dbe6",
    "jsf-0.82.schema.json": "8bae002c25e723db7ee1f26afde680ae1a2b1a8f6b4b4b0fd65dc3becb090aae",
}
DIGEST = re.compile(r"^sha256:[a-f0-9]{64}$")
HEX_SHA256 = re.compile(r"^[a-f0-9]{64}$")
REVISION = re.compile(r"^[a-f0-9]{40}$")
# The serial number is derived from the image and source, so one image at one revision always gets one serial.
SERIAL_NAMESPACE = uuid.UUID("6f1d3c2e-8f0b-5b7a-9c1e-1286a0b5d000")


class SbomError(ValueError):
    pass


def purl(component, distribution):
    kind, _, rest = component["source"]["path"].partition(":")
    name, version = component["name"], component["version"]
    if kind == "deb":
        arch = rest.rsplit(":", 1)[-1]
        return f"pkg:deb/{distribution}/{name}@{version}?arch={arch}"
    if kind == "python":
        return f"pkg:pypi/{re.sub(r'[-_.]+', '-', name).lower()}@{version}"
    if kind == "npm":
        scope, _, bare = name.rpartition("/")
        return f"pkg:npm/{scope.replace('@', '%40')}/{bare}@{version}" if scope else f"pkg:npm/{name}@{version}"
    return None


def convert(inventory, binding):
    revision, manifest = binding.get("sourceRevision"), binding.get("manifestDigest")
    if inventory.get("sourceRevision") != revision or not isinstance(revision, str) or not REVISION.fullmatch(revision):
        raise SbomError("source_revision_unbound")
    if not isinstance(manifest, str) or not DIGEST.fullmatch(manifest):
        raise SbomError("manifest_digest_invalid")
    config = binding.get("configDigest")
    if not isinstance(config, str) or not DIGEST.fullmatch(config):
        raise SbomError("config_digest_invalid")
    candidate, rootfs, rootfs_bytes = inventory.get("candidate"), binding.get("rootfsSha256"), binding.get("rootfsBytes")
    if (not isinstance(candidate, dict) or candidate.get("mediaType") != "application/x-tar"
            or not isinstance(rootfs, str) or not HEX_SHA256.fullmatch(rootfs) or candidate.get("sha256") != rootfs
            or type(rootfs_bytes) is not int or rootfs_bytes <= 0
            or type(candidate.get("bytes")) is not int or candidate["bytes"] != rootfs_bytes):
        raise SbomError("rootfs_unbound")

    images = [c for c in inventory["components"] if c["kind"] == "native_package"]
    if len(images) != 1:
        raise SbomError("image_component_unbound")
    image = images[0]
    image_source = image.get("source")
    if (image.get("version") != manifest or not image.get("name") or image["name"] != binding.get("image")
            or not isinstance(image_source, dict) or not image_source.get("path")
            or image_source["path"] != binding.get("dockerfile") or image_source.get("revision") != revision
            or image_source.get("artifactDigest") != manifest.removeprefix("sha256:")):
        raise SbomError("image_component_unbound")
    ref = lambda c: c["id"]
    root = {
        "type": "container", "bom-ref": ref(image), "name": binding["image"], "version": manifest,
        "hashes": [{"alg": "SHA-256", "content": manifest.removeprefix("sha256:")}],
        "properties": [
            {"name": "gefi:source-revision", "value": revision},
            {"name": "gefi:dockerfile", "value": binding["dockerfile"]},
            {"name": "gefi:manifest-digest", "value": manifest},
            {"name": "gefi:config-digest", "value": binding["configDigest"]},
            {"name": "gefi:rootfs-sha256", "value": binding["rootfsSha256"]},
        ],
    }
    distribution = binding.get("distribution", "debian")  # an image without os-release gets the Debian default
    if distribution not in ("debian", "ubuntu"):
        raise SbomError("distribution_unknown")
    components = []
    for component in inventory["components"]:
        if component is image:
            continue
        entry = {"type": "library", "bom-ref": ref(component), "name": component["name"], "version": component["version"]}
        if component["kind"] == "code":
            entry.update(type="application", properties=[{"name": "gefi:first-party", "value": component["source"]["path"]},
                                                         {"name": "gefi:source-revision", "value": revision}])
        else:
            locator = purl(component, distribution)
            if locator is None:
                raise SbomError(f"component_kind_unknown:{component['id']}")
            entry["purl"] = locator
        digest = component["source"].get("artifactDigest")
        if digest:
            entry["hashes"] = [{"alg": "SHA-256", "content": digest}]
        components.append(entry)
    components.sort(key=lambda c: (c["type"], c["name"], c["version"], c["bom-ref"]))
    return {
        "bomFormat": "CycloneDX", "specVersion": "1.6",
        "serialNumber": f"urn:uuid:{uuid.uuid5(SERIAL_NAMESPACE, f'{manifest}|{revision}')}",
        "version": 1,
        "metadata": {"tools": {"components": [{"type": "application", "name": "gefi image_sbom.py", "version": revision}]},
                     "component": root},
        "components": components,
        "dependencies": [{"ref": ref(image), "dependsOn": [c["bom-ref"] for c in components]}],
    }


def schema_store():
    store = {}
    for name, expected in SCHEMA_SHA256.items():
        raw = (SCHEMAS/name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != expected:
            raise SbomError(f"schema_pin_mismatch:{name}")
        store[name] = json.loads(raw)
    return store


def validate(document):
    """Errors from the pinned CycloneDX 1.6 schema, as sorted strings; empty means valid."""
    import jsonschema
    from referencing import Registry, Resource
    store = schema_store()
    registry = Registry().with_resources([(name, Resource.from_contents(schema)) for name, schema in store.items()]
                                         + [(schema["$id"], Resource.from_contents(schema)) for schema in store.values() if "$id" in schema])
    validator = jsonschema.Draft7Validator(store["bom-1.6.schema.json"], registry=registry)
    return sorted(f"{'/'.join(map(str, error.absolute_path))}: {error.message}" for error in validator.iter_errors(document))


def render(document):
    return (json.dumps(document, indent=2, sort_keys=True) + "\n").encode()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("inventory_dir", type=Path, help="directory holding inventory.json and image-binding.json")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        document = convert(json.loads((args.inventory_dir/"inventory.json").read_text()),
                           json.loads((args.inventory_dir/"image-binding.json").read_text()))
        errors = validate(document)
    except (OSError, ValueError, KeyError) as error:
        print(f"sbom: failed: {error}", file=sys.stderr)
        return 1
    if errors:
        print("sbom: failed: schema\n" + "\n".join(errors[:20]), file=sys.stderr)
        return 1
    data = render(document)
    with open(args.out, "xb") as stream:
        stream.write(data)
    print(f"sbom: passed {args.out} sha256:{hashlib.sha256(data).hexdigest()} image {document['metadata']['component']['version']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
