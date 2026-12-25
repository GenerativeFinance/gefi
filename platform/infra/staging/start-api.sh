# Runs the identity relay and the API as one unit: if either stops, both stop and the platform starts a new container.
# They share a Unix socket in a directory only this user can write to, as the relay requires.
set -u
cd /app/apps/api
install -d -m 700 "$(dirname "$GEFI_IDENTITY_RELAY_SOCKET")" || exit 1
pids=()
stop() { trap - TERM INT; kill -TERM "${pids[@]}" 2>/dev/null; wait; exit "${1:-0}"; }
trap 'stop 0' TERM INT

# The relay needs neither the database address nor its password.
env -u DATABASE_URL ./node_modules/.bin/tsx src/identity-relay-main.ts &
pids+=($!)
for _ in {1..100}; do
  [ -S "$GEFI_IDENTITY_RELAY_SOCKET" ] && break
  kill -0 "${pids[0]}" 2>/dev/null || stop 1
  sleep 0.2
done
[ -S "$GEFI_IDENTITY_RELAY_SOCKET" ] || stop 1

./node_modules/.bin/tsx src/serve.ts &
pids+=($!)
wait -n
echo "the API or the identity relay stopped; stopping both" >&2
stop 1
