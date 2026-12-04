#!/usr/bin/env bash
# Run only a previously prepared, isolated local copy (prepare-local-pack.py).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fixture="${1:?path to a prepared local modpack copy}"
java="${2:?absolute path to Java 17 binary}"
port="${3:-25573}"
mode="${4:-classic}"
[[ "$java" = /* && -x "$java" && "$port" =~ ^[0-9]+$ ]]
(( port >= 1024 && port <= 65535 ))
[[ "$mode" = classic || "$mode" = mixed ]]
args=()
if [[ "$mode" = mixed ]]; then args+=(--mixed-recipes); fi
cd "$fixture"
grep -Fxq 'server-ip=127.0.0.1' server.properties
grep -Fxq "server-port=$port" server.properties
grep -Fxq 'eula=true' eula.txt
[[ -f libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt ]]
log="$(mktemp -d /tmp/omni-exact-result-XXXXXXXX)"
echo "Local proof directory: $log"
mkfifo "$log/server-input"
exec 3<>"$log/server-input"
heap="${OMNI_PACK_TEST_HEAP_MB:-3200}"
[[ "$heap" =~ ^[0-9]+$ ]] && (( heap >= 1800 && heap <= 5000 ))
"$java" "-Xmx${heap}m" -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >"$log/server.log" 2>&1 &
pid=$!
clean() {
  if kill -0 "$pid" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for i in {1..35}; do kill -0 "$pid" 2>/dev/null || break; sleep .2; done
    kill "$pid" 2>/dev/null || true
  fi
  wait "$pid" || true
}
trap clean EXIT
for i in {1..180}; do
  grep -q 'Done (' "$log/server.log" && break
  kill -0 "$pid" || break
  sleep 1
done
grep 'Done (' "$log/server.log" || { tail -25 "$log/server.log"; exit 1; }
node "$here/local-inventory.js" "$port" --include-mods >"$log/inventory.json"
strict=0
diag=0
probe_once () {
  local suffix="$1"
  strict=0
  diag=0
  node "$here/probe-exact-pack.js" "$port" "${args[@]}" | tee "$log/strict${suffix}.jsonl" || strict=$?
  if (( strict == 0 )); then
    # A second strict session proves the server will accept a reconnect
    # without loosening preflight or reusing the first client's state.
    node "$here/probe-exact-pack.js" "$port" "${args[@]}" | tee "$log/reconnect${suffix}.jsonl" || diag=$?
  elif grep -Fq '"code":"REQUIRED_CHANNEL_UNSUPPORTED"' "$log/strict${suffix}.jsonl"; then
    node "$here/probe-exact-pack.js" "$port" "${args[@]}" --diagnostic-join | tee "$log/diagnostic${suffix}.jsonl" || diag=$?
  fi
}
probe_once ""
if [[ -n "${OMNI_PROBE_INBOX:-}" ]]; then
  [[ "$OMNI_PROBE_INBOX" = /tmp/* && -d "$OMNI_PROBE_INBOX" ]]
  printf '%s\n' "$log" > "$OMNI_PROBE_INBOX/ready"
  batch=0
  hold="${OMNI_PROBE_HOLD_SECONDS:-300}"
  [[ "$hold" =~ ^[0-9]+$ ]] && (( hold >= 15 && hold <= 900 ))
  for ((i=0; i<hold; i++)); do
    if [[ -f "$OMNI_PROBE_INBOX/stop" ]] || ! kill -0 "$pid" 2>/dev/null; then break; fi
    if [[ -f "$OMNI_PROBE_INBOX/next" ]]; then
      mv "$OMNI_PROBE_INBOX/next" "$OMNI_PROBE_INBOX/running"
      ((batch += 1))
      probe_once "-$batch"
      rm -f "$OMNI_PROBE_INBOX/running"
      if (( batch >= 4 || (strict == 0 && diag == 0) )); then break; fi
    fi
    sleep 1
  done
fi
grep -E 'OmniPackTest|mismatched|Mismatch' "$log/server.log" | tail -18 || true
python3 - "$log/server.log" <<'PY'
import json, re, sys
from pathlib import Path
lines = Path(sys.argv[1]).read_text(errors="replace")
matches = re.findall(r"Channels \[([^\]]+)\] rejected their client side version number", lines)
if matches:
    values = sorted(set(matches[-1].replace(" ", "").split(",")))
    print(json.dumps({"event": "server_confirmed_channel_rejection", "count": len(values), "channels": values}))
PY
printf 'strict_exit=%s followup_exit=%s\n' "$strict" "$diag"
if (( strict != 0 || diag != 0 )); then exit 1; fi
