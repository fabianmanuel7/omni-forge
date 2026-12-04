#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="${1:?Forge 47.4.10 libraries directory required}"
java="${2:?Java 17 binary required}"
eula="${3:?Previously accepted local EULA file required}"
game="${4:?GameStages 15.0.2 JAR required}"
bookshelf="${5:?Bookshelf 20.2.15 JAR required}"
port="${6:-25584}"

[[ "$libs" = /* && "$java" = /* && "$game" = /* && "$bookshelf" = /* ]]
[[ -f "$libs/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt" && -x "$java" ]]
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 ))
grep -q '^eula=true[[:space:]]*$' "$eula"
node -e 'for (const key of ["MOD_SHA256", "LIBRARY_SHA256"]) console.log(require(process.argv[1])[key])' \
  "$here/gamestages.js" | paste -d ' ' - - | (
    read -r game_hash book_hash
    printf '%s  %s\n' "$game_hash" "$game" "$book_hash" "$bookshelf" | sha256sum -c -
  )

work="$(mktemp -d /tmp/omni-gamestages-proof-XXXXXXXX)"
echo "TEST_RUN=$work"
cp "$eula" "$work/eula.txt"
cd "$work"
mkdir -p mods config world/datapacks/probe/data/omni/recipes
ln -s "$libs" libraries
cp "$game" "$bookshelf" mods/
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
online-mode=false
enforce-secure-profile=false
enable-query=false
enable-rcon=false
gamemode=spectator
force-gamemode=true
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF
cat > world/datapacks/probe/pack.mcmeta <<'PACK'
{"pack":{"pack_format":15,"description":"Isolated Bookshelf recipe wire verification"}}
PACK
cat > world/datapacks/probe/data/omni/recipes/probe_shaped.json <<'SHAPED'
{"type":"bookshelf:shaped_durability","pattern":["A"],"key":{"A":{"item":"minecraft:stick"}},"result":{"item":"minecraft:wooden_sword"},"damageAmount":137}
SHAPED
cat > world/datapacks/probe/data/omni/recipes/probe_shapeless.json <<'SHAPELESS'
{"type":"bookshelf:shapeless_durability","ingredients":[{"item":"minecraft:stick"}],"result":{"item":"minecraft:wooden_axe"},"damageAmount":257}
SHAPELESS

mkfifo admin-console
exec 3<>admin-console
"$java" -Xmx1000m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server=$!
cleanup () {
  if kill -0 "$server" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for _ in {1..30}; do kill -0 "$server" 2>/dev/null || break; sleep .2; done
    kill "$server" 2>/dev/null || true
  fi
  wait "$server" || true
}
trap cleanup EXIT
for _ in {1..75}; do
  grep -q 'Done (' server.log && break
  kill -0 "$server" || break
  sleep 1
done
grep -q 'Done (' server.log || { tail -20 server.log; exit 1; }

node "$here/gamestages-local.js" "$port" 27 omni_fixture --require-fixture-recipes |
  tee client.jsonl | (
    seen=0
    while IFS= read -r line; do
      printf '%s\n' "$line"
      if [[ "$line" == *'"gamestages_synced"'* ]]; then
        ((++seen))
        if (( seen == 1 )); then printf 'gamestage add GameStagesLocal omni_fixture\n' >&3; fi
        if (( seen == 2 )); then printf 'gamestage remove GameStagesLocal omni_fixture\n' >&3; fi
      fi
    done
  )
grep -E 'GameStagesLocal joined the game|GameStagesLocal left the game' server.log
