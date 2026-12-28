"""Field classification and secret redaction for CI intelligence records (#1617, parent #1595).

Contract: `gefi.ci-intel.redaction.v1`.

Every record is redacted **before** it is written durably, embedded or shown to a model. Redaction is driven by a
classification policy that names every field. A field with no classification is refused (`unclassified_field`), so a
new upstream field cannot slip through unredacted.

Classes:
- `attribution`: identity of the evidence (repository, revision, run id, artifact digest, schema id, timestamp). Kept
  verbatim, but only if it matches its declared format exactly. A value that does not match is refused
  (`attribution_invalid`), because a free-form value in an attribution slot could carry anything.
- `public`: kept after every string in it has been scanned and secrets replaced.
- `internal`: as `public` for the `persist` and `embed` sinks. For the `model` sink it is withheld entirely.
- `secret`: always replaced by `[REDACTED:field]`, whatever it contains, including whole objects or arrays.

Paths use `.` between object fields, `[]` for every array element and `{}` for the values of a map whose keys are free
(for example an environment block). Map keys are scanned and redacted like values, since a key can be a secret.

Detectors (see `DETECTORS`) find token, key and credential formats, authorization headers, URL userinfo, private-key
blocks, JWTs, credential assignments, high-entropy strings and any literal the caller registers as a known secret
(with its URL-encoded and base64 forms). A match is replaced by `[REDACTED:<detector>]`. Markers carry the detector
name only, never a hash or a prefix of the secret.

After redaction the output is serialized and scanned again. If any detector or literal still matches, the record is
refused (`residual_secret`) instead of being returned.

`redact_text` handles free-form logs line by line, and `redact_filename` handles path components.

Stdlib only. Python 3.11 or later.
"""
from __future__ import annotations

import base64
import dataclasses
import json
import math
import re
import urllib.parse
from collections import Counter
from typing import Any, Iterable, Mapping

CONTRACT = "gefi.ci-intel.redaction.v1"

CLASSES = frozenset({"attribution", "public", "internal", "secret"})
SINKS = frozenset({"persist", "embed", "model"})
REASONS = frozenset({
    "policy_invalid", "sink_invalid", "unclassified_field", "attribution_invalid", "value_type_refused",
    "residual_secret", "literal_invalid",
})

FORMATS = {
    "repository": re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}\Z"),
    "sha": re.compile(r"^[0-9a-f]{40}\Z"),
    "digest": re.compile(r"^sha256:[0-9a-f]{64}\Z"),
    "schema": re.compile(r"^[a-z0-9][a-z0-9.-]{0,127}\.v[0-9]{1,4}\Z"),
    "timestamp": re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?Z\Z"),
    "positive_int": None,  # checked by type, not regex
}


class RedactionRefused(Exception):
    """`reason` is one of `REASONS`; `path` is the field path (never a value)."""

    def __init__(self, reason: str, path: str | None = None):
        assert reason in REASONS, reason
        super().__init__(reason if path is None else f"{reason}: {path}")
        self.reason, self.path = reason, path


@dataclasses.dataclass(frozen=True)
class Rule:
    cls: str
    format: str | None = None

    def __post_init__(self):
        if self.cls not in CLASSES:
            raise RedactionRefused("policy_invalid")
        if (self.cls == "attribution") != (self.format is not None):
            raise RedactionRefused("policy_invalid")
        if self.format is not None and self.format not in FORMATS:
            raise RedactionRefused("policy_invalid")


# --- detectors -------------------------------------------------------------------------------------------------------
# Each detector is (name, compiled pattern, group to replace). Group 0 replaces the whole match; a higher group keeps
# the surrounding context (for example the header name) and replaces only the credential.
_D = [
    ("private_key", r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|[\s\S]*)", 0),
    ("github_token", r"\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})\b", 0),
    ("aws_access_key_id", r"\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA)[A-Z0-9]{16}\b", 0),
    ("slack_token", r"\bxox[abposr]-[A-Za-z0-9-]{10,}\b", 0),
    ("slack_webhook", r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+", 0),
    ("stripe_key", r"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b", 0),
    ("google_api_key", r"\bAIza[0-9A-Za-z_-]{35}\b", 0),
    ("npm_token", r"\bnpm_[A-Za-z0-9]{36}\b", 0),
    ("llm_api_key", r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b", 0),
    ("jwt", r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b", 0),
    # The whole header value: the scheme word can be anything, and a Digest value has several parts.
    ("authorization", r"(?i)\b(?:proxy-)?authorization\b[\"']?\s*[:=]\s*([\"'])?((?(1)(?:\\.|(?!\1)[^\\\r\n]){4,}|[^\s\"'][^\r\n]{3,}))", 2),
    ("bearer", r"(?i)\bbearer\s+([A-Za-z0-9._~+/=-]{12,})", 1),
    # Up to the last `@` before the path. The user name may be empty (`redis://:password@host`).
    ("url_userinfo", r"(?i)\b[a-z][a-z0-9+.-]{0,30}://((?=[^/\s@]*:|[^/\s:@]{16,}@)[^/\s]*)@", 1),
    # `name=value` pairs after a `Cookie` or `Set-Cookie` header name, to the end of the line.
    ("cookie", r"(?i)\bcookie\b[\"']?\s{0,8}:\s{0,8}[\"']?([^\s\"'=;:]{1,128}=[^\r\n\"']{4,})", 1),
    # `curl -u user:password`. A numeric pair is a container uid and gid, and a URL is handled above.
    ("cli_credential", r"(?<![\w-])(?:-u|--user|--proxy-user)[ =]{1,8}([\"'])?(?!\d+:\d+(?![\w]))(?![A-Za-z][\w+.-]*://)"
                       r"((?(1)[^\s\"':]{0,128}:[^\r\n\"']+|[^\s\"':]{0,128}:[^\s\"']+))", 2),
    ("cli_credential", r"(?i)(?<![\w-])--[a-z0-9-]{0,40}(?:secret|token|passw(?:or)?d|pwd|key|credential)[ \t]{1,8}"
                       r"([\"'])?((?(1)[^\r\n\"']{4,}|[^\s\"'-][^\s\"']{7,}))", 2),
    # No pattern for the text before the keyword: an open-ended one takes quadratic time on `a-a-a-...`.
    ("credential_assignment",
     r"(?i)(?:secret|token|passw(?:or)?d|pwd|api[_-]?key|private[_-]?key|credential|access[_-]?key|x-auth)"
     r"[A-Z0-9_.-]{0,64}[\"']?\s{0,8}[:=]\s{0,8}([\"'])?((?(1)(?:\\.|(?!\1)[^\\\r\n]){8,}|[^\s\"',;]{8,}))", 2),
]
DETECTORS = tuple((name, re.compile(pattern), group) for name, pattern, group in _D)
_HIGH_ENTROPY = re.compile(r"[A-Za-z0-9+/_=-]{32,}")
_SERIALIZED_END = re.compile(r'(?<!\\)"|\\[nr]')
_SCAFFOLD = re.compile(r"(?i)\b(?:bearer|basic|digest|token|apikey)\b|[^A-Za-z0-9]")
_MARKER = re.compile(r"\[REDACTED:[a-z_]+\]|\[WITHHELD:internal\]")


def _is_marker(text: str) -> bool:
    """Whether a captured credential is only the output of redaction: markers, scheme words and separators.

    A marker beside other text is not enough. An earlier detector may have replaced only part of the credential.
    """
    rest, markers = _MARKER.subn("", text)
    return markers > 0 and not _SCAFFOLD.sub("", rest)


def _entropy(text: str) -> float:
    counts = Counter(text)
    return -sum(c / len(text) * math.log2(c / len(text)) for c in counts.values())


def _high_entropy(token: str) -> bool:
    """Long tokens with lower case, upper case and digits and high entropy.

    Lower-case hex (SHAs, sha256 digests) has only two character classes, so it is never flagged; attribution needs it.
    """
    classes = sum(bool(re.search(p, token)) for p in (r"[a-z]", r"[A-Z]", r"[0-9]"))
    return classes >= 3 and _entropy(token) >= 4.2


class Redactor:
    """Scan and redact strings. `literals` are known secret values (for example those configured for a runner)."""

    def __init__(self, literals: Iterable[str] = ()):
        variants = set()
        for literal in literals:
            if not isinstance(literal, str) or len(literal) < 8:
                raise RedactionRefused("literal_invalid")
            raw = literal.encode()
            variants.update({literal, urllib.parse.quote(literal, safe=""), urllib.parse.quote_plus(literal),
                             base64.b64encode(raw).decode().rstrip("="),
                             base64.urlsafe_b64encode(raw).decode().rstrip("=")})
        # Longest first, so a literal that contains another is replaced whole.
        self._literals = sorted(variants, key=len, reverse=True)

    def scan(self, text: str) -> list[str]:
        """Detector names that match `text` (empty if clean). Markers themselves never match."""
        hits = [name for literal in self._literals if literal in text for name in ["known_secret"]]
        for name, pattern, group in DETECTORS:
            for match in pattern.finditer(text):
                # In serialized JSON a line ends at an escaped line break or at the first unescaped quote.
                if not _is_marker(_SERIALIZED_END.split(match.group(group), maxsplit=1)[0] or match.group(group)):
                    hits.append(name)
                    break
        for token in _HIGH_ENTROPY.findall(_MARKER.sub(" ", text)):
            if _high_entropy(token):
                hits.append("high_entropy")
                break
        return hits

    def _redact_literals(self, text: str) -> tuple[str, Counter]:
        found: Counter = Counter()
        for literal in self._literals:
            if literal in text:
                found["known_secret"] += text.count(literal)
                text = text.replace(literal, "[REDACTED:known_secret]")
        return text, found

    def redact_text(self, text: str) -> tuple[str, Counter]:
        """Redact one string. Returns the new text and a count of replacements per detector."""
        text, found = self._redact_literals(text)
        for name, pattern, group in DETECTORS:
            def replace(match, name=name, group=group):
                if _is_marker(match.group(group)):  # already redacted by an earlier, more specific detector
                    return match.group(0)
                found[name] += 1
                if group == 0:
                    return f"[REDACTED:{name}]"
                start, end = match.span(group)
                base = match.start()
                whole = match.group(0)
                return whole[: start - base] + f"[REDACTED:{name}]" + whole[end - base:]
            text = pattern.sub(replace, text)

        def entropy(match):
            token = match.group(0)
            if _high_entropy(token):
                found["high_entropy"] += 1
                return "[REDACTED:high_entropy]"
            return token
        text = _HIGH_ENTROPY.sub(entropy, text)
        return text, found

    def redact_log(self, text: str) -> tuple[str, Counter]:
        """Redact a log. Known secrets and private-key blocks can span lines, so they are removed first; then each
        line is redacted."""
        text, total = self._redact_literals(text)
        name, pattern, _ = DETECTORS[0]

        def block(match):
            total[name] += 1
            return f"[REDACTED:{name}]"
        text = pattern.sub(block, text)
        lines = []
        for line in text.split("\n"):
            clean, found = self.redact_text(line)
            total.update(found)
            lines.append(clean)
        return "\n".join(lines), total

    def redact_filename(self, name: str) -> tuple[str, Counter]:
        """Redact each `/`-separated component, producing a relative name made only of safe characters.

        Empty components are dropped, so the name is never absolute. `.` and `..` become `_`.
        """
        name, total = self._redact_literals(name)  # a known secret can contain `/`
        parts = []
        for part in name.split("/"):
            if part in ("", ".", ".."):
                parts += ["_"] if part else []
                continue
            clean, found = self.redact_text(part)
            total.update(found)
            clean = re.sub(r"\[REDACTED:([a-z_]+)\]", r"REDACTED-\1", clean)
            parts.append(re.sub(r"[^A-Za-z0-9._-]", "_", clean))
        return "/".join(parts) or "_", total


def check_policy(policy: Mapping[str, Rule]) -> None:
    if not isinstance(policy, Mapping) or not policy:
        raise RedactionRefused("policy_invalid")
    for path, rule in policy.items():
        if not isinstance(path, str) or not path or not isinstance(rule, Rule):
            raise RedactionRefused("policy_invalid")
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*(?:\[\]|\{\})*(?:\.[A-Za-z_][A-Za-z0-9_]*(?:\[\]|\{\})*)*", path):
            raise RedactionRefused("policy_invalid")


def _check_attribution(value: Any, fmt: str, path: str) -> None:
    if fmt == "positive_int":
        ok = isinstance(value, int) and not isinstance(value, bool) and value > 0
    else:
        ok = isinstance(value, str) and bool(FORMATS[fmt].match(value))
    if not ok:
        raise RedactionRefused("attribution_invalid", path)


def _declared(policy: Mapping[str, Rule]) -> frozenset[str]:
    """Every policy path and every container prefix of one (`a.b[].c` gives `a`, `a.b`, `a.b[]`, `a.b[].c`)."""
    out = set()
    for path in policy:
        for index, char in enumerate(path):
            if char in ".[{":
                out.add(path[:index])
            if char in "]}":
                out.add(path[: index + 1])
        out.add(path)
    out.discard("")
    return frozenset(out)


class _Walk:
    def __init__(self, policy: Mapping[str, Rule], sink: str, redactor: Redactor):
        self.policy, self.sink, self.redactor = policy, sink, redactor
        self.declared = _declared(policy)
        self.findings: Counter = Counter()

    def string(self, text: str, path: str) -> str:
        clean, found = self.redactor.redact_text(text)
        for name, count in found.items():
            self.findings[(path, name)] += count
        return clean

    def value(self, value: Any, path: str) -> Any:
        rule = self.policy.get(path)
        if rule is None and isinstance(value, dict):
            # A free map takes its values' class as a whole: its keys belong to it and can be just as sensitive.
            values = self.policy.get(f"{path}{{}}")
            if values is not None and values.cls in ("secret", "internal"):
                rule = values
        if rule is not None and rule.cls == "secret":
            self.findings[(path, "field")] += 1
            return "[REDACTED:field]"
        if rule is not None and rule.cls == "internal" and self.sink == "model":
            self.findings[(path, "withheld")] += 1
            return "[WITHHELD:internal]"
        if isinstance(value, dict):
            return self.mapping(value, path)
        if isinstance(value, list):
            return [self.value(item, f"{path}[]") for item in value]
        if rule is None:
            raise RedactionRefused("unclassified_field", path or "<root>")
        if rule.cls == "attribution":
            _check_attribution(value, rule.format, path)
            return value
        if isinstance(value, str):
            return self.string(value, path)
        if value is None or isinstance(value, (bool, int, float)):
            return value
        raise RedactionRefused("value_type_refused", path)

    def mapping(self, value: dict, path: str) -> dict:
        free = f"{path}{{}}"
        if free in self.policy:
            out = {}
            for key, item in value.items():
                clean_key = self.string(str(key), f"{free}<key>")
                while clean_key in out:  # two redacted keys must not overwrite each other
                    clean_key += "_"
                out[clean_key] = self.value(item, free)
            return out
        out = {}
        for key, item in value.items():
            child = f"{path}.{key}" if path else str(key)
            if not isinstance(key, str) or child not in self.declared:
                safe = f"{path}.<undeclared-key>" if path else "<undeclared-key>"
                raise RedactionRefused("unclassified_field", safe)
            out[key] = self.value(item, child)
        return out


def redact_record(record: Mapping, policy: Mapping[str, Rule], sink: str, redactor: Redactor | None = None) -> dict:
    """Redact one record for `sink`. Returns `{contract, sink, record, findings}`; raises `RedactionRefused`.

    `findings` lists `{path, detector, count}` sorted by path and detector. It never contains a value.
    """
    check_policy(policy)
    if sink not in SINKS:
        raise RedactionRefused("sink_invalid")
    if not isinstance(record, Mapping):
        raise RedactionRefused("value_type_refused", "<root>")
    redactor = redactor or Redactor()
    walk = _Walk(policy, sink, redactor)
    clean = walk.mapping(dict(record), "")
    if redactor.scan(json.dumps(clean, ensure_ascii=False)) or redactor.scan(json.dumps(clean)):
        raise RedactionRefused("residual_secret")
    findings = [{"path": path, "detector": name, "count": count}
                for (path, name), count in sorted(walk.findings.items())]
    return {"contract": CONTRACT, "sink": sink, "record": clean, "findings": findings}
