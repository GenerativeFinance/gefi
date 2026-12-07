"""Explicit synthetic claims with rendered photos for the GF-M12 experiment (#125).

`synthetic-claim-image-dgp-1.0.0`. Everything here is invented: no claimant, policy, device or
photograph is real, and results on it describe this process only.

Photos are rendered with Pillow (procedural scenes: a background gradient, 3-6 filled shapes and
sensor noise) and stored as the JPEG bytes a claimant would upload. Image reuse is real reuse of those
pixels after real transforms (JPEG recompression, downscaling, crops, brightness/contrast edits,
small rotations), so whether a perceptual hash still matches is decided by the hash, not by this
generator.

One call to `population(prefix, seed, image_budget, start)` builds one partition with its own claimants,
devices and scene families (nothing is shared between partitions). Claims are reported from `start` (UTC)
onwards and added until the image budget is reached.

* Ordinary claims: 1-4 photos of the claim's own damage scene, jittered per photo (different shots of
  one scene); about a third of scenes belong to a shared "popular object" family, so similar but
  distinct photos appear across unrelated claims (hard negatives for a near-duplicate check).
* Fraud `image_reuse`: one photo is a transformed copy of a photo from an earlier claim, of the same
  claimant (half) or of another claimant (half).
* Fraud `old_photo`: a photo captured before the loss date (metadata only).
* Fraud `inflated_amount`: the amount is multiplied by 3-6.
* Legitimate noise: missing EXIF (no capture time), edits before the report, a few edits after the
  report, and a few oversized uploads (PNG at 4x resolution).

`truth` gives each claim's fraud kind and each reused image's source and transform. It is used to
label the evaluation and for descriptive strata only.
"""
from __future__ import annotations

import io
import math
import random
from datetime import datetime, timedelta, timezone

from PIL import Image, ImageDraw, ImageEnhance

VERSION = "synthetic-claim-image-dgp-1.0.0"
SIZE = (160, 120)
PARAMS = {
    "claimantsPerImageBudget": 0.35, "devicesPerClaimant": [1, 2], "photosPerClaim": [1, 4],
    "popularFamilies": 25, "popularShare": 0.35,
    "fraudShares": {"image_reuse": 0.15, "old_photo": 0.03, "inflated_amount": 0.03},
    "reuseSameClaimantShare": 0.5,
    "transforms": ["exact_copy", "jpeg_q70", "jpeg_q40", "downscale_0.6", "crop_8pct", "brightness_contrast",
                   "rotate_3deg", "downscale_crop_jpeg"],
    "uploadQuality": 90, "exifShare": 0.85, "modifiedShare": 0.4, "editAfterReportShare": 0.03,
    "oversizeShare": 0.02, "maxImageBytes": 40000,
    "peerGroups": {"auto": 250000, "home": 600000, "travel": 80000}, "amountLogSd": 0.5,
}


def _iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _scene(rng):
    return {"bg": [tuple(rng.randrange(256) for _ in range(3)) for _ in range(2)],
            "shapes": [{"kind": rng.choice(["ellipse", "rectangle", "polygon"]),
                        "box": sorted(rng.sample(range(10, 150), 2)) + sorted(rng.sample(range(10, 110), 2)),
                        "color": tuple(rng.randrange(256) for _ in range(3)),
                        "points": [(rng.randrange(160), rng.randrange(120)) for _ in range(5)]}
                       for _ in range(rng.randint(3, 6))]}


def _jitter(scene, rng, amount):
    out = {"bg": [tuple(max(0, min(255, c + rng.randint(-amount, amount))) for c in col) for col in scene["bg"]],
           "shapes": []}
    for s in scene["shapes"]:
        dx, dy = rng.randint(-amount, amount), rng.randint(-amount, amount)
        x0, x1, y0, y1 = s["box"]
        out["shapes"].append({**s, "box": [x0 + dx, max(x0 + dx + 2, x1 + dx), y0 + dy, max(y0 + dy + 2, y1 + dy)],
                              "color": tuple(max(0, min(255, c + rng.randint(-amount, amount))) for c in s["color"]),
                              "points": [(x + dx, y + dy) for x, y in s["points"]]})
    return out


def _render(scene, rng):
    w, h = SIZE
    img = Image.new("RGB", SIZE)
    top, bottom = scene["bg"]
    px = img.load()
    for y in range(h):
        f = y / (h - 1)
        row = tuple(int(top[i] * (1 - f) + bottom[i] * f) for i in range(3))
        for x in range(w):
            px[x, y] = row
    d = ImageDraw.Draw(img)
    for s in scene["shapes"]:
        x0, x1, y0, y1 = s["box"]
        if s["kind"] == "ellipse":
            d.ellipse([x0, y0, x1, y1], fill=s["color"])
        elif s["kind"] == "rectangle":
            d.rectangle([x0, y0, x1, y1], fill=s["color"])
        else:
            d.polygon(s["points"], fill=s["color"])
    noise = Image.effect_noise(SIZE, rng.uniform(6, 14)).convert("RGB")
    return Image.blend(img, noise, 0.08)


def _jpeg(img, quality):
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def _png_large(img):
    buf = io.BytesIO()
    img.resize((SIZE[0] * 4, SIZE[1] * 4)).save(buf, format="PNG")
    return buf.getvalue()


def transform(data, kind, rng):
    """Apply a declared reuse transform to uploaded JPEG bytes; returns new JPEG bytes."""
    img = Image.open(io.BytesIO(data)).convert("RGB")
    q = PARAMS["uploadQuality"]
    if kind == "exact_copy":
        return data
    if kind == "jpeg_q70":
        return _jpeg(img, 70)
    if kind == "jpeg_q40":
        return _jpeg(img, 40)
    if kind == "downscale_0.6":
        return _jpeg(img.resize((int(SIZE[0] * 0.6), int(SIZE[1] * 0.6))), q)
    if kind == "crop_8pct":
        dx, dy = int(SIZE[0] * 0.08), int(SIZE[1] * 0.08)
        return _jpeg(img.crop((dx, dy, SIZE[0] - dx, SIZE[1] - dy)), q)
    if kind == "brightness_contrast":
        img = ImageEnhance.Brightness(img).enhance(rng.choice([0.85, 1.15]))
        return _jpeg(ImageEnhance.Contrast(img).enhance(rng.choice([0.85, 1.15])), q)
    if kind == "rotate_3deg":
        return _jpeg(img.rotate(rng.choice([-3, 3]), resample=Image.BILINEAR), q)
    if kind == "downscale_crop_jpeg":
        dx, dy = int(SIZE[0] * 0.05), int(SIZE[1] * 0.05)
        small = img.crop((dx, dy, SIZE[0] - dx, SIZE[1] - dy)).resize((int(SIZE[0] * 0.7), int(SIZE[1] * 0.7)))
        return _jpeg(small, 50)
    raise ValueError(kind)


def population(prefix, seed, image_budget, start):
    p = PARAMS
    rng = random.Random(f"{VERSION}/{prefix}/{seed}")
    n_claimants = int(image_budget * p["claimantsPerImageBudget"])
    claimants = [f"{prefix}-p{i:04d}" for i in range(n_claimants)]
    devices = {c: [f"{prefix}-dv{i:04d}-{j}" for j in range(rng.randint(*p["devicesPerClaimant"]))]
               for i, c in enumerate(claimants)}
    families = [_scene(rng) for _ in range(p["popularFamilies"])]
    claims, images, payloads = [], [], {}
    truth = {"claimFraud": {}, "reuse": {}, "device": {}, "claimant": {}}
    n_images, k = 0, 0
    report = start
    by_claimant = {}
    while n_images < image_budget:
        k += 1
        report = report + timedelta(seconds=rng.randrange(600, 40000))
        claimant = rng.choice(claimants)
        group = rng.choice(sorted(p["peerGroups"]))
        loss = (report - timedelta(days=rng.randint(0, 20))).date()
        amount = max(100, int(p["peerGroups"][group] * math.exp(rng.gauss(0, p["amountLogSd"]))))
        r = rng.random()
        fs = p["fraudShares"]
        prior = [i for c in by_claimant.values() for i in c]
        if r < fs["image_reuse"] and prior:
            fraud = "image_reuse"
        elif r < fs["image_reuse"] + fs["old_photo"]:
            fraud = "old_photo"
        elif r < sum(fs.values()):
            fraud = "inflated_amount"
            amount *= rng.randint(3, 6)
        else:
            fraud = None
        cid = f"{prefix}-c{k:05d}"
        claims.append({"id": cid, "claimantId": claimant, "peerGroup": group, "lossDate": loss.isoformat(),
                       "reportedAt": _iso(report), "amountMinor": str(amount), "currency": "EUR"})
        truth["claimFraud"][cid] = fraud
        base = rng.choice(families) if rng.random() < p["popularShare"] else _scene(rng)
        n_photos = rng.randint(*p["photosPerClaim"])
        reuse_slot = rng.randrange(n_photos) if fraud == "image_reuse" else None
        old_slot = rng.randrange(n_photos) if fraud == "old_photo" else None
        device = rng.choice(devices[claimant])
        for j in range(n_photos):
            iid = f"{cid}-i{j}"
            upload = report + timedelta(seconds=rng.randrange(60, 3 * 86400))
            capture = datetime.combine(loss, datetime.min.time(), timezone.utc) + timedelta(seconds=rng.randrange(0, 86400))
            capture = min(capture, upload - timedelta(seconds=30))
            if j == reuse_slot:
                own = by_claimant.get(claimant, [])
                pool = own if own and rng.random() < p["reuseSameClaimantShare"] else prior
                source = rng.choice(pool)
                kind = rng.choice(p["transforms"])
                data = transform(payloads[source], kind, rng)
                truth["reuse"][iid] = {"source": source, "transform": kind,
                                       "sameClaimant": truth["claimant"][source] == claimant}
            else:
                data = _jpeg(_render(_jitter(base, rng, 6), rng), p["uploadQuality"])
            if j == old_slot:
                capture = capture - timedelta(days=rng.randint(30, 400))
            upload_bytes = len(data)
            if j != reuse_slot and rng.random() < p["oversizeShare"]:
                upload_bytes = len(_png_large(Image.open(io.BytesIO(data)).convert("RGB")))
            exif = rng.random() < p["exifShare"]
            modified = None
            if rng.random() < p["modifiedShare"]:  # an edit before the report is legitimate; a few come after it
                if rng.random() < p["editAfterReportShare"]:
                    modified = report + timedelta(seconds=rng.randrange(60, 3600))
                else:
                    modified = min(capture + timedelta(seconds=rng.randrange(60, 3600)), report)
            payloads[iid] = data
            truth["device"][iid] = device
            truth["claimant"][iid] = claimant
            images.append({"id": iid, "claimId": cid, "uploadedAt": _iso(upload),
                           "captureTimestamp": _iso(capture) if exif else None,
                           "modifiedAt": _iso(modified) if modified else None, "exifPresent": exif,
                           "byteSize": upload_bytes})
            n_images += 1
        by_claimant.setdefault(claimant, []).extend(f"{cid}-i{j}" for j in range(n_photos))
    return {"prefix": prefix, "claims": claims, "images": images, "payloads": payloads, "truth": truth,
            "lastReportedAt": _iso(report)}
