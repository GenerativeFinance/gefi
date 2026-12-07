#!/usr/bin/env bash
# Explicit research-candidate gate for S02; never selects a fallback backend.
set -euo pipefail
packet_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd -- "$packet_root/../../../.."
packet_python="${GEFI_PACKET_PYTHON:-python3.11}"
for packet_arg in "$@"; do
  case "$packet_arg" in
    # The child argparse also accepts unambiguous --c/--ca/--cas prefixes.
    --c*)
      echo 'required Packet gate does not permit partial case selection' >&2
      exit 2
      ;;
  esac
done
"$packet_python" -m unittest discover -s "$packet_root/tests" -v
exec "$packet_python" "$packet_root/pilot_v2.py" "$@"
