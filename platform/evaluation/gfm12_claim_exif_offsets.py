"""Synthetic JPEG time validation for the existing referral-only claim screen."""
from datetime import datetime, timedelta, timezone
from io import BytesIO
import re

from PIL import Image

DATETIME_ORIGINAL, OFFSET_ORIGINAL, EXIF_IFD = 0x9003, 0x9011, 0x8769
DATETIME, OFFSET = 0x0132, 0x9010
MAX_BYTES = 20_000_000
MAX_PIXELS = 40_000_000
LOCAL_TIME = re.compile(r'[0-9]{4}:[0-9]{2}:[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}')
UTC_OFFSET = re.compile(r'([+-])([0-9]{2}):([0-9]{2})')


def _read_time(value, offset):
    if value is None:
        return None, None, 'timestamp_absent'
    if offset is None:
        return None, None, 'offset_absent'
    if offset == 'Z':
        zone = timezone.utc
    else:
        match = UTC_OFFSET.fullmatch(offset) if isinstance(offset, str) else None
        if not match:
            return None, None, 'offset_invalid'
        sign, hour, minute = match.groups()
        hours, minutes = int(hour), int(minute)
        if hours > 14 or minutes > 59 or (hours == 14 and minutes):
            return None, None, 'offset_invalid'
        # Negative zero is used to encode an unknown offset in some time formats.
        if sign == '-' and hours == minutes == 0:
            return None, None, 'offset_unknown'
        delta = timedelta(hours=hours, minutes=minutes)
        zone = timezone(delta if sign == '+' else -delta)
    if not isinstance(value, str) or not LOCAL_TIME.fullmatch(value):
        return None, None, 'timestamp_invalid'
    try:
        local = datetime.strptime(value, '%Y:%m:%d %H:%M:%S').replace(tzinfo=zone)
        instant = local.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None, None, 'timestamp_invalid'
    return local, instant, 'parsed_explicit_offset'


def _utc_text(instant):
    return instant.isoformat(timespec='seconds').replace('+00:00', 'Z') if instant is not None else None


def read_synthetic_jpeg_times(payload):
    """Return admitted screening fields plus a separate review trace."""
    if not isinstance(payload, bytes) or not 1 <= len(payload) <= MAX_BYTES:
        raise ValueError('JPEG payload outside research byte bound')
    with Image.open(BytesIO(payload)) as image:
        if image.format != 'JPEG' or image.width * image.height > MAX_PIXELS:
            raise ValueError('JPEG payload outside research format or pixel bound')
        exif = image.getexif()
        sub = exif.get_ifd(EXIF_IFD) if exif else {}
        capture_local, capture, capture_status = _read_time(sub.get(DATETIME_ORIGINAL), sub.get(OFFSET_ORIGINAL))
        _, modified, modified_status = _read_time(exif.get(DATETIME), sub.get(OFFSET))
        capture_admitted = capture
        # The legacy photo-before-loss rule compares a UTC day to a date-only claim.
        # Leave the normalized instant for review when converting changes the calendar day.
        if capture is not None and capture_local.date() != capture.date():
            capture_status = 'calendar_day_ambiguous_for_screening'
            capture_admitted = None
        return {
            'screeningFields': {'exifPresent': bool(exif), 'captureTimestamp': _utc_text(capture_admitted),
                                'modifiedAt': _utc_text(modified), 'byteSize': len(payload)},
            'reviewTrace': {'captureStatus': capture_status, 'captureUtc': _utc_text(capture),
                            'modifiedStatus': modified_status, 'modifiedUtc': _utc_text(modified),
                            'authority': 'caller_declared_metadata_requires_human_review'},
        }
