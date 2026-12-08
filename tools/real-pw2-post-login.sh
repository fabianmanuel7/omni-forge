#!/usr/bin/env bash
set -euo pipefail
umask 077

# Stock Forge serialization only: no client connections or player login.
usage='Usage: bash tools/real-pw2-post-login.sh PACK_DIR JDK17_DIR APPROVED_TEST_EULA RESULTS_DIR [PORT=25743]'
fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $# -ge 4 && $# -le 5 ]] || fail "$usage"
pack=$(realpath -e -- "$1"); jdk=$(realpath -e -- "$2")
eula=$(realpath -e -- "$3"); results=$(realpath -e -- "$4")
port=${5:-25743}
requirements=${OMNI_PW2_CAPTURE_REQUIREMENTS:-0}
[[ "$requirements" == 0 || "$requirements" == 1 ]] || fail 'OMNI_PW2_CAPTURE_REQUIREMENTS must be 0 or 1'
samples=${OMNI_PW2_CAPTURE_PLAY_SAMPLES:-0}
exposure=${OMNI_PW2_EXPOSURE_LENS:-0}
naturalist=${OMNI_PW2_NATURALIST:-0}
remaining=${OMNI_PW2_REMAINING_DATAPACKS:-0}
libraries_play=${OMNI_PW2_LIBRARY_PLAY:-0}
registry_frames=${OMNI_PW2_REGISTRY_FRAMES:-0}
phase_proof=${OMNI_PW2_PHASE_PROOF:-0}
item_potion=${OMNI_PW2_ITEM_POTION:-0}
lrt_melee=${OMNI_PW2_LRT_MELEE:-0}
block_entities=${OMNI_PW2_BLOCK_ENTITIES:-0}
augments=${OMNI_PW2_AUGMENTS:-0}
tf_enforcement=${OMNI_PW2_TF_ENFORCEMENT:-0}
menu_types=${OMNI_PW2_MENU_TYPES:-0}
ae_keys=${OMNI_PW2_AE_KEYS:-0}
aether_advancement_sound=${OMNI_PW2_AETHER_ADVANCEMENT_SOUND:-0}
recipe_serializer=${OMNI_PW2_RECIPE_SERIALIZER:-0}
particle_type=${OMNI_PW2_PARTICLE_TYPE:-0}
tf_tiny_bird_variant=${OMNI_PW2_TF_TINY_BIRD_VARIANT:-0}
painting_variant=${OMNI_PW2_PAINTING_VARIANT:-0}
block_catalog=${OMNI_PW2_BLOCK_CATALOG:-0}
entity_data_serializer=${OMNI_PW2_ENTITY_DATA_SERIALIZER:-0}
mob_effect=${OMNI_PW2_MOB_EFFECT:-0}
throwable_type=${OMNI_PW2_THROWABLE_TYPE:-0}
dwarf_rabbit_variant=${OMNI_PW2_DWARF_RABBIT_VARIANT:-0}
enchantment=${OMNI_PW2_ENCHANTMENT:-0}
entity_type=${OMNI_PW2_ENTITY_TYPE:-0}
forge_config_queue=${OMNI_PW2_FORGE_CONFIG_QUEUE:-0}
corpse_config_view=${OMNI_PW2_CORPSE_CONFIG_VIEW:-0}
[[ "$corpse_config_view" == 0 || ( "$corpse_config_view" == 1 && "$forge_config_queue" == 1 ) ]] ||
  fail 'Corpse SERVER view needs the same-boot config queue capture'
quarryplus_config_view=${OMNI_PW2_QUARRYPLUS_CONFIG_VIEW:-0}
[[ "$quarryplus_config_view" == 0 || ( "$quarryplus_config_view" == 1 && "$forge_config_queue" == 1 ) ]] ||
  fail 'QuarryPlus SERVER view requires the same-boot config queue capture'
toms_config_view=${OMNI_PW2_TOMS_CONFIG_VIEW:-0}
lrt_config_view=${OMNI_PW2_LRT_CONFIG_VIEW:-0}
undergarden_crit=${OMNI_PW2_UNDERGARDEN_CRIT:-0}
[[ "$lrt_config_view" == 0 || ( "$lrt_config_view" == 1 && "$forge_config_queue" == 1 ) ]] ||
  fail 'LR Tactical server config view needs the same-boot config queue capture'
[[ "$undergarden_crit" == 0 || ( "$undergarden_crit" == 1 && "$particle_type" == 1 ) ]] ||
  fail 'Undergarden pulse needs native particle capture'
[[ "$toms_config_view" == 0 || ( "$toms_config_view" == 1 && "$forge_config_queue" == 1 ) ]] ||
  fail 'Tom’s server config view needs the same-boot config queue capture'
for capture in "$forge_config_queue" "$enchantment" "$entity_type" "$mob_effect" "$throwable_type" "$dwarf_rabbit_variant" "$entity_data_serializer" "$block_catalog" "$particle_type" "$tf_tiny_bird_variant" "$painting_variant" "$aether_advancement_sound" "$recipe_serializer" "$lrt_melee" "$block_entities" "$augments" "$tf_enforcement" "$menu_types" "$ae_keys"; do
  [[ "$capture" == 0 || ( "$capture" == 1 && "$registry_frames" == 1 ) ]] ||
    fail 'Detached registry samples require same-boot registry frames'
done
[[ "$tf_enforcement" == 0 || "$remaining" == 1 ]] || fail 'Twilight enforcement needs the same-boot stock datapack capture'
[[ "$item_potion" == 0 || ( "$item_potion" == 1 && "$registry_frames" == 1 ) ]] || fail 'Item and potion writers require same-boot registry frames'
mob_types=${OMNI_PW2_MOB_TYPES:-0}
[[ "$mob_types" == 0 || ( "$mob_types" == 1 && "$registry_frames" == 1 ) ]] || fail 'Mob metadata requires same-boot registry frames'
stock_sound=${OMNI_PW2_STOCK_SOUND:-0}
stock_command_tree=${OMNI_PW2_FULL_COMMAND_TREE:-0}
[[ "$stock_sound" == 0 || ( "$stock_sound" == 1 && "$registry_frames" == 1 ) ]] || fail 'Stock sound samples require same-boot registry frames'
[[ "$stock_command_tree" == 0 || ( "$stock_command_tree" == 1 && "$registry_frames" == 1 ) ]] || fail 'Stock commands tree requires same-boot registry frames'
full_login=${OMNI_PW2_FULL_LOGIN:-0}
remaining_commands=${OMNI_PW2_REMAINING_COMMANDS:-0}
[[ "$full_login" == 0 || ( "$full_login" == 1 && "$requirements" == 1 ) ]] || fail 'Native Login capture requires the stock lab requirements capture'
[[ "$remaining_commands" == 0 || ( "$remaining_commands" == 1 && "$registry_frames" == 1 ) ]] || fail 'Remaining command samples require same-boot registry frames'
command_catalog=${OMNI_PW2_COMMAND_CATALOG:-0}
[[ "$command_catalog" == 0 || ( "$command_catalog" == 1 && "$registry_frames" == 1 ) ]] || fail 'Command argument catalog requires same-boot registry frames'
fluid_relations=${OMNI_PW2_FLUID_RELATIONS:-0}
channel_inventory=${OMNI_PW2_CHANNEL_INVENTORY:-0}
bountiful_board=${OMNI_PW2_BOUNTIFUL_BOARD:-0}
[[ "$bountiful_board" == 0 || ( "$bountiful_board" == 1 && "$channel_inventory" == 1 ) ]] ||
  fail 'Bountiful Board fixture needs same-boot channels'
deep_aether_sync=${OMNI_PW2_DEEP_AETHER_SYNC:-0}
[[ "$deep_aether_sync" == 0 || ( "$deep_aether_sync" == 1 && "$channel_inventory" == 1 ) ]] ||
  fail 'Deep Aether sync fixture needs same-boot channels'
createaddition_native=${OMNI_PW2_CREATEADDITION_NATIVE:-0}
[[ "$createaddition_native" == 0 || ( "$createaddition_native" == 1 && "$channel_inventory" == 1 ) ]] ||
  fail 'CreateAddition native writers require same-boot channel registration'
disenchant_placed=${OMNI_PW2_DISENCHANT_PLACED:-0}
[[ "$disenchant_placed" == 0 || ( "$disenchant_placed" == 1 && "$channel_inventory" == 1 && "$registry_frames" == 1 ) ]] ||
  fail 'disenchant-placed needs same-boot channel registration and registry evidence'
disenchant_item_owners=${OMNI_PW2_DISENCHANT_ITEM_OWNERS:-0}
[[ "$disenchant_item_owners" == 0 || ( "$disenchant_item_owners" == 1 && "$item_potion" == 1 ) ]] ||
  fail 'disenchant-item-owners needs same-boot item inventory'
platform_variants=${OMNI_PW2_PLATFORM_VARIANTS_NATIVE:-0}
[[ "$platform_variants" == 0 || ( "$platform_variants" == 1 && "$channel_inventory" == 1 && "$entity_type" == 1 ) ]] ||
  fail 'platform-variants-native needs same-boot channel registration and registry evidence'
lootr_cart_native=${OMNI_PW2_LOOTR_CART_NATIVE:-0}
[[ "$lootr_cart_native" == 0 || ( "$lootr_cart_native" == 1 && "$entity_type" == 1 && "$channel_inventory" == 1 ) ]] ||
  fail 'Lootr cart capture requires same-boot entity types and channel registrations'
lost_aether_holders=${OMNI_PW2_LOST_AETHER_HOLDERS:-0}
[[ "$lost_aether_holders" == 0 || ( "$lost_aether_holders" == 1 && "$entity_type" == 1 && "$channel_inventory" == 1 ) ]] ||
  fail 'Lost Aether holders need same-boot entity types and channel registrations'
[[ "$undergarden_crit" == 0 || "$channel_inventory" == 1 ]] ||
  fail 'Undergarden pulse needs native channel registration capture'
glitchcore_native=${OMNI_PW2_GLITCHCORE_NATIVE:-0}
wither_native=${OMNI_PW2_WITHER_NATIVE:-0}
serene_seasons_native=${OMNI_PW2_SERENE_SEASONS_NATIVE:-0}
configlib_native=${OMNI_PW2_CONFIGLIB_NATIVE:-0}
moon_supp_native=${OMNI_PW2_MOONLIGHT_SUPPLEMENTARIES_NATIVE:-0}
tier_native=${OMNI_PW2_TIER_SORTING_NATIVE:-0}
signpost_native=${OMNI_PW2_SIGNPOST_NATIVE:-0}
mezz_native=${OMNI_PW2_MEZZ_CONFIG_NATIVE:-0}
comforts_native=${OMNI_PW2_COMFORTS_NATIVE:-0}
mezz_chunks_native=${OMNI_PW2_MEZZ_CHUNKS_NATIVE:-0}
disenchant_native=${OMNI_PW2_DISENCHANT_NATIVE:-0}
tacz_startup_native=${OMNI_PW2_TACZ_STARTUP_NATIVE:-0}
supp_datapack_native=${OMNI_PW2_SUPPLEMENTARIES_DATAPACK_NATIVE:-0}
tacz_data_native=${OMNI_PW2_TACZ_DATA_NATIVE:-0}
jea_native=${OMNI_PW2_JEA_NATIVE:-0}
easy_magic_native=${OMNI_PW2_EASY_MAGIC_NATIVE:-0}
for native in "$jea_native" "$easy_magic_native" "$tacz_data_native" "$supp_datapack_native" "$tacz_startup_native" "$comforts_native" "$mezz_chunks_native" "$disenchant_native" "$glitchcore_native" "$wither_native" "$serene_seasons_native" "$configlib_native" "$moon_supp_native" "$tier_native" "$signpost_native" "$mezz_native"; do
  [[ "$native" == 0 || ( "$native" == 1 && "$channel_inventory" == 1 ) ]] ||
    fail 'Native channel writers require the same-boot channel registration inventory'
done
bagus_play=${OMNI_PW2_BAGUS_PLAY:-0}
cei_edits=${OMNI_PW2_CEI_EDITS:-0}
[[ "$cei_edits" == 0 || ( "$cei_edits" == 1 && "$requirements" == 1 ) ]] || fail 'CEI edit samples require stock capture requirements'
bagus_item_dialog=${OMNI_PW2_BAGUS_ITEM_DIALOG:-0}
[[ "$bagus_item_dialog" == 0 || ( "$bagus_item_dialog" == 1 && "$registry_frames" == 1 ) ]] || fail 'Bagus item dialog samples require same-boot registry frames'
[[ "$tacz_data_native" == 0 || "$phase_proof" == 1 ]] || fail 'TaCZ entity samples require same-boot native login mapping'
[[ "$channel_inventory" == 0 || ( "$channel_inventory" == 1 && "$requirements" == 1 ) ]] || fail 'Channel inventory requires the stock lab requirements capture'
[[ "$bagus_play" == 0 || ( "$bagus_play" == 1 && "$requirements" == 1 ) ]] || fail 'Bagus samples require the stock lab requirements capture'
[[ "$fluid_relations" == 0 || ( "$fluid_relations" == 1 && "$registry_frames" == 1 ) ]] || fail 'Fluid relations require the stock lab registry frames'
[[ "$phase_proof" == 0 || ( "$phase_proof" == 1 && "$requirements" == 1 ) ]] || fail 'Phase and command samples require the stock lab requirements capture'
[[ "$registry_frames" == 0 || ( "$registry_frames" == 1 && "$requirements" == 1 ) ]] || fail 'Registry frame samples require the stock lab requirements capture'
[[ "$libraries_play" == 0 || ( "$libraries_play" == 1 && "$requirements" == 1 ) ]] || fail 'Library PLAY samples require the stock lab requirements capture'
[[ "$remaining" == 0 || ( "$remaining" == 1 && "$requirements" == 1 ) ]] || fail 'Additional datapack samples require the stock lab requirements capture'
[[ "$naturalist" == 0 || ( "$naturalist" == 1 && "$requirements" == 1 ) ]] || fail 'Naturalist sample requires the stock lab requirements capture'
[[ "$exposure" == 0 || ( "$exposure" == 1 && "$requirements" == 1 ) ]] || fail 'Exposure sample requires the stock lab requirements capture'
[[ "$samples" == 0 || ( "$samples" == 1 && "$requirements" == 1 ) ]] || fail 'PLAY samples require the stock lab requirements capture'
[[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && (( port >= 1024 && port <= 65535 )) || fail 'Invalid port'
[[ -d "$pack" && -d "$results" && "$results" != "$pack" && "$results" != "$pack/"* && -f "$eula" ]] || fail "$usage"
for tool in java javac jar; do [[ -x "$jdk/bin/$tool" ]] || fail 'Use a complete Java 17 JDK'; done
unset JAVA_TOOL_OPTIONS JDK_JAVA_OPTIONS _JAVA_OPTIONS
"$jdk/bin/java" -version 2>&1 | grep -E 'version "17(\.|")' >/dev/null || fail 'Expected Java 17'
grep -Eq '^eula=true[[:space:]]*$' "$eula" || fail 'Use an existing approved local test EULA'
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
run=$(mktemp -d "$results/pw2-post-XXXXXXXX")
server=$(mktemp -d "$results/.pw2-post-server-XXXXXXXX")
pid=''
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for (( n=0; n<15; n++ )); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; fi
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$server"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for p in mods config libraries kubejs mod_data; do
  [[ -d "$pack/$p" ]] || fail "Missing stock pack part: $p"
  cp -a --reflink=auto -- "$pack/$p" "$server/"
done
cd "$server"
# Pins the exact original pack and only accepts the stock local configs.
actual=$(cd mods; find . -maxdepth 1 -type f -name '*.jar' -printf '%f\0' |
  LC_ALL=C sort -z | xargs -0 sha256sum -- | sha256sum | cut -d' ' -f1)
[[ "$actual" == '40233469be757481479b3167f53f4a1ab14c0148fdf772d76aea7efbf22360b5' ]] || fail 'Server JARs differ from stock PW2 9.3.0'
sha256sum --check --status <<'SHAS'
cbfbabfb7f7cd59a553ebb4b40aef768dc13a65d96d60919aecc8236360ff05d  config/backpacked.backpack.toml
efdaadf971793469e24dde4124018966058b13720d7e397570c877fefe437c2c  config/refurbished_furniture.server.toml
6c6652cb17c0319eb38a48e4362bda7a7f81ad45140407ddd8f2403433bbb447  config/backpacked.server.toml
ec666d5d094b6cb94ba803fa5ad6b6c9f61e6a2633af698ad27b54e7fde02b87  config/backpacked.augments.toml
SHAS
fixture="$here/fixtures/pw2-post-login"
forge="libraries/net/minecraftforge/forge/1.20.1-47.4.20"
cp -- "$eula" eula.txt
mkdir -p probe/META-INF home tmp
cp -- "$fixture/mods.toml" probe/META-INF/
classpath="$forge/forge-1.20.1-47.4.20-server.jar:$(find libraries -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
sources=("$fixture/Pw2PostLoginProbe.java" "$fixture/Pw2LoginRequirements.java" "$fixture/Pw2ExposureLensProbe.java")
if [[ "$samples" == 1 ]]; then
  sources+=("$fixture/Pw2ExposureTwilightPlayProbe.java")
  for src in pw2-backpacked-play-encoder.java pw2-framework-play-encoder.java; do
    if [[ -f "$here/../client/addons/$src" ]]; then sources+=("$here/../client/addons/$src"); fi
  done
fi
if [[ "$serene_seasons_native" == 1 ]]; then
  sources+=("$fixture/Pw2SereneSeasonsProbe.java")
fi
if [[ "$moon_supp_native" == 1 ]]; then sources+=("$fixture/Pw2MoonlightSupplementariesProbe.java"); fi
if [[ "$tier_native" == 1 ]]; then sources+=("$fixture/Pw2TierSortingProbe.java"); fi
if [[ "$signpost_native" == 1 ]]; then sources+=("$fixture/Pw2SignpostProbe.java"); fi
if [[ "$tacz_data_native" == 1 ]]; then sources+=("$fixture/Pw2TaCzDataProbe.java"); fi
if [[ "$supp_datapack_native" == 1 ]]; then sources+=("$fixture/Pw2SuppDataProbe.java"); fi
if [[ "$tacz_startup_native" == 1 ]]; then sources+=("$fixture/Pw2TaCzStartupProbe.java"); fi
if [[ "$disenchant_native" == 1 ]]; then sources+=("$fixture/Pw2DisenchantingProbe.java"); fi
if [[ "$mezz_chunks_native" == 1 ]]; then sources+=("$fixture/Pw2MezzChunksProbe.java"); fi
if [[ "$comforts_native" == 1 ]]; then sources+=("$fixture/Pw2ComfortsNativeProbe.java"); fi
if [[ "$mezz_native" == 1 ]]; then sources+=("$fixture/Pw2MezzConfigProbe.java"); fi
if [[ "$configlib_native" == 1 ]]; then
  sources+=("$fixture/Pw2ConfigLibProbe.java")
fi
if [[ "$glitchcore_native" == 1 ]]; then
  sources+=("$fixture/Pw2GlitchCoreProbe.java")
fi
if [[ "$wither_native" == 1 ]]; then
  sources+=("$fixture/Pw2WitherProbe.java")
  classpath="$classpath:mods/wither_spawn_animation-1.6.2-forge-1.20.1.jar"
fi
if [[ "$libraries_play" == 1 ]]; then
  sources+=("$fixture/Pw2BlueprintPlayProbe.java" "$fixture/Pw2GeckoLibPlayProbe.java")
fi
if [[ "$phase_proof" == 1 ]]; then
  sources+=("$fixture/Pw2CommandArgumentsProbe.java")
fi
if [[ "$lrt_melee" == 1 ]]; then sources+=("$fixture/Pw2MeleeTypeFixtures.java"); fi
if [[ "$tf_enforcement" == 1 ]]; then
  sources+=("$fixture/Pw2TfEnforcementFixtures.java")
  classpath="$classpath:mods/twilightforest-1.20.1-4.3.2508-universal.jar"
fi
if [[ "$ae_keys" == 1 ]]; then
  sources+=("$fixture/Pw2AeKeyFixtures.java")
  classpath="$classpath:mods/appliedenergistics2-forge-15.4.12.jar"
fi
if [[ "$menu_types" == 1 ]]; then sources+=("$fixture/Pw2MenuTypeFixtures.java"); fi
if [[ "$augments" == 1 ]]; then
  sources+=("$fixture/Pw2AugmentFixtures.java")
  classpath="$classpath:mods/backpacked-forge-1.20.1-3.0.9.jar:mods/framework-forge-1.20.1-0.8.0.jar"
fi
if [[ "$block_entities" == 1 ]]; then sources+=("$fixture/Pw2BlockEntityFixtures.java"); fi
if [[ "$item_potion" == 1 ]]; then sources+=("$fixture/Pw2ItemPotionProbe.java"); fi
if [[ "$mob_types" == 1 ]]; then
  sources+=("$fixture/Pw2MobTypesProbe.java")
  classpath="$classpath:mods/aether-1.20.1-1.5.2-neoforge.jar"
fi
if [[ "$aether_advancement_sound" == 1 ]]; then
  sources+=("$fixture/Pw2AetherAdvancementSoundProbe.java")
  if [[ "$mob_types" == 0 ]]; then classpath="$classpath:mods/aether-1.20.1-1.5.2-neoforge.jar"; fi
fi
if [[ "$recipe_serializer" == 1 ]]; then sources+=("$fixture/Pw2RecipeSerializerProbe.java"); fi
if [[ "$entity_data_serializer" == 1 ]]; then
  sources+=("$fixture/Pw2EntityDataSerializerProbe.java")
  classpath="$classpath:mods/block_factorys_bosses-2.1.2-forge-1.20.1.jar"
fi
if [[ "$forge_config_queue" == 1 ]]; then
  sources+=("$fixture/Pw2ForgeConfigQueueProbe.java" "$fixture/Pw2SmallServerConfigProbe.java")
fi
if [[ "$quarryplus_config_view" == 1 ]]; then sources+=("$fixture/Pw2QuarryPlusConfigProbe.java"); fi
if [[ "$enchantment" == 1 ]]; then sources+=("$fixture/Pw2EnchantmentProbe.java"); fi
if [[ "$entity_type" == 1 ]]; then sources+=("$fixture/Pw2EntityTypeProbe.java"); fi
if [[ "$createaddition_native" == 1 ]]; then
  sources+=("$here/../client/addons/pw2-createaddition-java/Pw2CreateAdditionNative.java")
  classpath="$classpath:mods/createaddition-1.20.1-1.3.3.jar"
fi
if [[ "$disenchant_placed" == 1 ]]; then
  sources+=("$fixture/Pw2DisenchantPlaced.java")
fi
if [[ "$bountiful_board" == 1 ]]; then
  sources+=("$here/../client/addons/pw2-bountiful-board-java/Pw2BountifulBoardProbe.java")
  classpath="$classpath:mods/Bountiful-6.0.4+1.20.1-forge.jar:mods/Kambrik-6.1.1+1.20.1-forge.jar:mods/kotlinforforge-4.13.0-all.jar"
fi
if [[ "$deep_aether_sync" == 1 ]]; then
  sources+=("$fixture/Pw2DeepAetherSync.java")
fi
if [[ "$disenchant_item_owners" == 1 ]]; then
  sources+=("$fixture/Pw2DisenchantItemOwners.java")
fi
if [[ "$platform_variants" == 1 ]]; then
  sources+=("$fixture/Pw2PlatformVariantsProbe.java")
  classpath="$classpath:mods/Platform-forge-1.20.1-1.4.2.jar:mods/VanillaBackport-forge-1.20.1-1.2.2.jar"
fi
if [[ "$lootr_cart_native" == 1 ]]; then
  sources+=("$fixture/Pw2LootrCartProbe.java")
  classpath="$classpath:mods/lootr-forge-1.20-0.7.35.94.jar"
fi
if [[ "$lost_aether_holders" == 1 ]]; then
  sources+=("$fixture/Pw2LostAetherHolders.java")
  classpath="$classpath:mods/lost_aether_content-1.20.1-1.2.3.jar"
fi
if [[ "$mob_effect" == 1 ]]; then sources+=("$fixture/Pw2MobEffectProbe.java"); fi
if [[ "$throwable_type" == 1 ]]; then sources+=("$fixture/Pw2ThrowableTypeProbe.java"); fi
if [[ "$dwarf_rabbit_variant" == 1 ]]; then
  sources+=("$fixture/Pw2DwarfRabbitVariantProbe.java")
  if [[ "$tf_enforcement" == 0 && "$tf_tiny_bird_variant" == 0 ]]; then
    classpath="$classpath:mods/twilightforest-1.20.1-4.3.2508-universal.jar"
  fi
fi
if [[ "$block_catalog" == 1 ]]; then sources+=("$fixture/Pw2BlockCatalogProbe.java"); fi
if [[ "$particle_type" == 1 ]]; then sources+=("$fixture/Pw2ParticleTypeProbe.java"); fi
if [[ "$undergarden_crit" == 1 ]]; then
  sources+=("$here/../client/addons/pw2-undergarden-crit-java/Pw2UndergardenCritProbe.java")
fi
if [[ "$tf_tiny_bird_variant" == 1 ]]; then
  sources+=("$fixture/Pw2TinyBirdVariantProbe.java")
  if [[ "$tf_enforcement" == 0 ]]; then classpath="$classpath:mods/twilightforest-1.20.1-4.3.2508-universal.jar"; fi
fi
if [[ "$painting_variant" == 1 ]]; then sources+=("$fixture/Pw2PaintingVariantProbe.java"); fi
if [[ "$stock_sound" == 1 ]]; then sources+=("$fixture/Pw2StockSoundProbe.java"); fi
if [[ "$stock_command_tree" == 1 ]]; then sources+=("$fixture/Pw2FullCommandTreeProbe.java"); fi
if [[ "$full_login" == 1 ]]; then sources+=("$fixture/Pw2FullLoginProbe.java"); fi
if [[ "$remaining_commands" == 1 ]]; then sources+=("$fixture/Pw2RemainingCommandProbe.java"); fi
if [[ "$command_catalog" == 1 ]]; then sources+=("$fixture/Pw2CommandCatalogProbe.java"); fi
if [[ "$channel_inventory" == 1 ]]; then sources+=("$fixture/Pw2ChannelInventory.java"); fi
if [[ "$bagus_play" == 1 ]]; then sources+=("$fixture/Pw2BagusPlayProbe.java"); fi
if [[ "$cei_edits" == 1 ]]; then sources+=("$fixture/Pw2CeiEditProbe.java"); fi
if [[ "$bagus_item_dialog" == 1 ]]; then sources+=("$fixture/Pw2BagusItemDialogProbe.java"); fi
if [[ "$jea_native" == 1 ]]; then
  sources+=("$fixture/Pw2JeArchaeologyProbe.java")
  classpath="$classpath:mods/jearchaeology-1.20.1-1.0.4.jar:mods/jei-1.20.1-forge-15.75.0.244.jar"
fi
if [[ "$easy_magic_native" == 1 ]]; then
  sources+=("$fixture/Pw2EasyMagicProbe.java")
  classpath="$classpath:mods/EasyMagic-v8.0.1-1.20.1-Forge.jar:mods/PuzzlesLib-v8.1.36-1.20.1-Forge.jar"
fi
if [[ "$fluid_relations" == 1 ]]; then
  sources+=("$fixture/Pw2FluidRelationsProbe.java")
fi
"$jdk/bin/javac" --release 17 -proc:none -cp "$classpath" -d probe "${sources[@]}"
"$jdk/bin/jar" --create --file mods/omni-pw2-local-post-probe.jar -C probe .
cat > server.properties <<PROPS
server-ip=127.0.0.1
server-port=$port
enable-status=false
enable-query=false
enable-rcon=false
online-mode=true
enforce-secure-profile=true
white-list=true
enforce-whitelist=true
level-name=pw2-post-login-probe
level-seed=20261205
view-distance=6
simulation-distance=6
PROPS
voice=config/voicechat/voicechat-server.properties
sed -i -E "s/^port=.*/port=$port/; s/^bind_address=.*/bind_address=127.0.0.1/" "$voice"
grep -Fxq "port=$port" "$voice" && grep -Fxq 'bind_address=127.0.0.1' "$voice" || fail 'Voice Chat must bind to loopback'
mkfifo commands
exec 3<>commands
HOME="$server/home" XDG_CACHE_HOME="$server/home/cache" TMPDIR="$server/tmp" OMNI_PW2_POST_CAPTURE=1 OMNI_PW2_QUARRYPLUS_CONFIG_VIEW="$quarryplus_config_view" OMNI_PW2_JEA_NATIVE="$jea_native" OMNI_PW2_EASY_MAGIC_NATIVE="$easy_magic_native" OMNI_PW2_CAPTURE_REQUIREMENTS="$requirements" OMNI_PW2_EXPOSURE_LENS="$exposure" OMNI_PW2_NATURALIST="$naturalist" OMNI_PW2_REMAINING_DATAPACKS="$remaining" OMNI_PW2_LIBRARY_PLAY="$libraries_play" OMNI_PW2_REGISTRY_FRAMES="$registry_frames" OMNI_PW2_PHASE_PROOF="$phase_proof" OMNI_PW2_STOCK_SOUND="$stock_sound" OMNI_PW2_FULL_COMMAND_TREE="$stock_command_tree" OMNI_PW2_FULL_LOGIN="$full_login" OMNI_PW2_MOB_TYPES="$mob_types" OMNI_PW2_ITEM_POTION="$item_potion" OMNI_PW2_LRT_MELEE="$lrt_melee" OMNI_PW2_BLOCK_ENTITIES="$block_entities" OMNI_PW2_AUGMENTS="$augments" OMNI_PW2_TF_ENFORCEMENT="$tf_enforcement" OMNI_PW2_MENU_TYPES="$menu_types" OMNI_PW2_AE_KEYS="$ae_keys" OMNI_PW2_AETHER_ADVANCEMENT_SOUND="$aether_advancement_sound" OMNI_PW2_RECIPE_SERIALIZER="$recipe_serializer" OMNI_PW2_PARTICLE_TYPE="$particle_type" OMNI_PW2_TF_TINY_BIRD_VARIANT="$tf_tiny_bird_variant" OMNI_PW2_PAINTING_VARIANT="$painting_variant" OMNI_PW2_BLOCK_CATALOG="$block_catalog" OMNI_PW2_ENTITY_DATA_SERIALIZER="$entity_data_serializer" OMNI_PW2_MOB_EFFECT="$mob_effect" OMNI_PW2_THROWABLE_TYPE="$throwable_type" OMNI_PW2_DWARF_RABBIT_VARIANT="$dwarf_rabbit_variant" OMNI_PW2_ENCHANTMENT="$enchantment" OMNI_PW2_ENTITY_TYPE="$entity_type" OMNI_PW2_CREATEADDITION_NATIVE="$createaddition_native" OMNI_PW2_PLATFORM_VARIANTS_NATIVE="$platform_variants" OMNI_PW2_DISENCHANT_PLACED="$disenchant_placed" OMNI_PW2_DISENCHANT_ITEM_OWNERS="$disenchant_item_owners" OMNI_PW2_LOOTR_CART_NATIVE="$lootr_cart_native" OMNI_PW2_LOST_AETHER_HOLDERS="$lost_aether_holders" OMNI_PW2_FORGE_CONFIG_QUEUE="$forge_config_queue" OMNI_PW2_REMAINING_COMMANDS="$remaining_commands" OMNI_PW2_COMMAND_CATALOG="$command_catalog" OMNI_PW2_FLUID_RELATIONS="$fluid_relations" OMNI_PW2_CHANNEL_INVENTORY="$channel_inventory" OMNI_PW2_GLITCHCORE_NATIVE="$glitchcore_native" OMNI_PW2_WITHER_NATIVE="$wither_native" OMNI_PW2_SERENE_SEASONS_NATIVE="$serene_seasons_native" OMNI_PW2_CONFIGLIB_NATIVE="$configlib_native" OMNI_PW2_MOONLIGHT_SUPPLEMENTARIES_NATIVE="$moon_supp_native" OMNI_PW2_TIER_SORTING_NATIVE="$tier_native" OMNI_PW2_SIGNPOST_NATIVE="$signpost_native" OMNI_PW2_MEZZ_CONFIG_NATIVE="$mezz_native" OMNI_PW2_COMFORTS_NATIVE="$comforts_native" OMNI_PW2_MEZZ_CHUNKS_NATIVE="$mezz_chunks_native" OMNI_PW2_DISENCHANT_NATIVE="$disenchant_native" OMNI_PW2_TACZ_STARTUP_NATIVE="$tacz_startup_native" OMNI_PW2_SUPPLEMENTARIES_DATAPACK_NATIVE="$supp_datapack_native" OMNI_PW2_TACZ_DATA_NATIVE="$tacz_data_native" OMNI_PW2_BAGUS_PLAY="$bagus_play" OMNI_PW2_CEI_EDITS="$cei_edits" OMNI_PW2_DEEP_AETHER_SYNC="$deep_aether_sync" OMNI_PW2_BOUNTIFUL_BOARD="$bountiful_board" OMNI_PW2_BAGUS_ITEM_DIALOG="$bagus_item_dialog" \
  "$jdk/bin/java" -Xms128M -Xmx2048M -XX:ActiveProcessorCount=2 -XX:+ExitOnOutOfMemoryError \
  -Dforge.disableUpdateCheck=true "-Duser.home=$server/home" "-Djava.io.tmpdir=$server/tmp" \
  @"$forge/unix_args.txt" nogui <&3 3<&- >"$run/console.log" 2>&1 &
pid=$!
deadline=$((SECONDS + 300))
until [[ -d pw2-stock-post-frames ]]; do
  if [[ -f pw2-stock-post.failed ]]; then fail "Stock writer fixture failed: $(cat pw2-stock-post.failed) ($run)"; fi
  kill -0 "$pid" 2>/dev/null || fail "Forge exited early: $run"
  (( SECONDS < deadline )) || fail "Stock writer fixture timed out: $run"
  sleep 1
done
grep -Fq "Starting Minecraft server on 127.0.0.1:$port" "$run/console.log" || fail "Expected loopback: $run"
printf 'stop\n' >&3
deadline=$((SECONDS + 40))
while kill -0 "$pid" 2>/dev/null; do
  (( SECONDS < deadline )) || fail "Forge did not stop cleanly: $run"
  sleep 1
done
wait "$pid" || fail "Forge shutdown failed: $run"
pid=''
grep -Fq 'Stopping server' "$run/console.log" || fail "Forge did not stop cleanly: $run"
if grep -Eq 'logged in with entity id|joined the game' "$run/console.log"; then fail "Unexpected player connection: $run"; fi
if [[ "$naturalist" == 1 && ! -s pw2-stock-post-frames/naturalist-variants.nbt ]]; then
  fail "Naturalist writer fixture missing: $run"
fi
if [[ "$remaining" == 1 && ( ! -s pw2-stock-post-frames/exposure-registries.nbt || ! -s pw2-stock-post-frames/twilight-registries.nbt ) ]]; then
  fail "Exposure or Twilight writer fixture missing: $run"
fi
cp -a -- pw2-stock-post-frames "$run/"
if [[ "$libraries_play" == 1 ]]; then
  for library in blueprint geckolib; do
    [[ ! -f "pw2-stock-post-frames/$library-play.failed" ]] ||
      fail "$library writer fixture failed: $(cat "pw2-stock-post-frames/$library-play.failed") ($run)"
    compgen -G "pw2-stock-post-frames/$library-play-*.bin" >/dev/null ||
      fail "$library writer fixture missing: $run"
  done
fi
if [[ "$phase_proof" == 1 ]]; then
  for file in command-arguments-vanillabackport.bin command-arguments-vanillabackport.tsv early-tacz.bin early-tacz-tweaks.bin early-fml-modlist.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Phase proof missing $file: $run"
  done
fi
if [[ "$fluid_relations" == 1 ]]; then
  for file in forge-fluid-relations.tsv forge-fluid-authority.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native fluid evidence $file: $run"
  done
fi
if [[ "$channel_inventory" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/channel-inventory.failed ]] || fail "Channel inventory failed: $(cat pw2-stock-post-frames/channel-inventory.failed) ($run)"
  for file in channel-inventory.tsv channel-packets.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing channel inventory: $file ($run)"
  done
fi
if [[ "$lootr_cart_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/lootr-cart-native.failed ]] ||
    fail "Lootr cart capture failed: $(cat pw2-stock-post-frames/lootr-cart-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/lootr-cart-native.tsv ]] || fail "Missing Lootr cart capture: $run"
fi
if [[ "$lost_aether_holders" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/lost-aether-holders.failed ]] ||
    fail "Lost Aether holder capture failed: $(cat pw2-stock-post-frames/lost-aether-holders.failed) ($run)"
  [[ -s pw2-stock-post-frames/lost-aether-holders.tsv ]] || fail "Missing Lost Aether holder capture: $run"
fi
if [[ "$platform_variants" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/platform-variants-native.failed ]] ||
    fail "platform-variants-native capture failed: $(cat pw2-stock-post-frames/platform-variants-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/platform-variants-native.tsv ]] || fail "Missing platform-variants-native capture: $run"
fi
if [[ "$bountiful_board" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/bountiful-board.failed ]] ||
    fail "Bountiful Board fixture failed: $(cat pw2-stock-post-frames/bountiful-board.failed) ($run)"
  [[ -s pw2-stock-post-frames/bountiful-board.tsv ]] || fail "Missing Bountiful Board fixture: $run"
fi
if [[ "$deep_aether_sync" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/deep-aether-sync.failed ]] ||
    fail "Deep Aether sync fixture failed: $(cat pw2-stock-post-frames/deep-aether-sync.failed) ($run)"
  [[ -s pw2-stock-post-frames/deep-aether-sync.tsv ]] || fail "Missing Deep Aether sync fixture: $run"
fi
if [[ "$disenchant_item_owners" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/disenchant-item-owners.failed ]] ||
    fail "disenchant item owners capture failed: $(cat pw2-stock-post-frames/disenchant-item-owners.failed) ($run)"
  [[ -s pw2-stock-post-frames/disenchant-item-owners.tsv && -s pw2-stock-post-frames/disenchant-share-samples.tsv ]] ||
    fail "Missing disenchant item owners or share samples: $run"
fi
if [[ "$disenchant_placed" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/disenchant-placed.failed ]] ||
    fail "disenchant-placed capture failed: $(cat pw2-stock-post-frames/disenchant-placed.failed) ($run)"
  [[ -s pw2-stock-post-frames/disenchant-placed.tsv ]] || fail "Missing disenchant-placed capture: $run"
fi
if [[ "$createaddition_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/createaddition-native.failed ]] ||
    fail "CreateAddition writer fixture failed: $(cat pw2-stock-post-frames/createaddition-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/createaddition-native.tsv ]] || fail "Missing CreateAddition writer: $run"
fi
if [[ "$jea_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/jearchaeology-native.failed ]] || fail "JEArchaeology native writer failed: $(cat pw2-stock-post-frames/jearchaeology-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/jearchaeology-native.txt ]] || fail "Missing JEArchaeology writer evidence: $run"
fi
if [[ "$easy_magic_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/easy-magic-native.failed ]] || fail "Easy Magic native writer failed: $(cat pw2-stock-post-frames/easy-magic-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/easy-magic-native.txt ]] || fail "Missing Easy Magic writer evidence: $run"
fi
if [[ "$serene_seasons_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/serene-seasons-native.failed ]] || fail "Serene Seasons native writer failed: $(cat pw2-stock-post-frames/serene-seasons-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/serene-seasons-native-manifest.tsv ]] || fail "Missing Serene Seasons native manifest: $run"
  compgen -G 'pw2-stock-post-frames/serene-*.bin' >/dev/null || fail "Missing Serene Seasons native writer: $run"
fi
if [[ "$moon_supp_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/moonlight-supplementaries-native.failed ]] ||
    fail "Moonlight or Supplementaries capture failed: $(cat pw2-stock-post-frames/moonlight-supplementaries-native.failed) ($run)"
  for file in moonlight-login-notice.bin supplementaries-login-{empty,ascii,utf8}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$tier_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/tier-sorting-native.failed ]] ||
    fail "Forge tier sorting capture failed: $(cat pw2-stock-post-frames/tier-sorting-native.failed) ($run)"
  for file in tier-sorting-native.{bin,tsv}; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$signpost_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/signpost-native.failed ]] ||
    fail "Signpost capture failed: $(cat pw2-stock-post-frames/signpost-native.failed) ($run)"
  [[ -s pw2-stock-post-frames/signpost-play-join-notice.bin ]] || fail "Missing native writer: Signpost ($run)"
fi
if [[ "$tacz_data_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/tacz-data-native.failed ]] ||
    fail "TaCZ entity data capture failed: $(cat pw2-stock-post-frames/tacz-data-native.failed) ($run)"
  for file in tacz-data-entity-{full,subset}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$supp_datapack_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/supplementaries-datapack-native.failed ]] ||
    fail "Supplementaries datapack capture failed: $(cat pw2-stock-post-frames/supplementaries-datapack-native.failed) ($run)"
  for file in supplementaries-globe-{first,second}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$tacz_startup_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/tacz-startup-native.failed ]] ||
    fail "TaCZ capture failed: $(cat pw2-stock-post-frames/tacz-startup-native.failed) ($run)"
  for file in tacz-clock-{notice,ack}.bin tacz-assets-empty.bin tacz-assets-multipart-{0,1}.bin tacz-assets-stock-shape.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$disenchant_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/disenchanting-native.failed ]] ||
    fail "disenchanting-native failed: $(cat pw2-stock-post-frames/disenchanting-native.failed) ($run)"
  for file in disenchanting-native-manifest.tsv disenchanting-config-{all-off,alternating,reverse,cross,stock}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$mezz_chunks_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/mezz-chunks-native.failed ]] ||
    fail "mezz-chunks-native failed: $(cat pw2-stock-post-frames/mezz-chunks-native.failed) ($run)"
  for file in mezz-chunks-native-manifest.tsv mezz-chunks-native-{a,b}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$comforts_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/comforts-native.failed ]] ||
    fail "comforts-native failed: $(cat pw2-stock-post-frames/comforts-native.failed) ($run)"
  for file in comforts-native-manifest.tsv comforts-auto-sleep{,-extremes}.bin comforts-place-bag{,-origin}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$mezz_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/mezz-config-native.failed ]] ||
    fail "MezzConfig capture failed: $(cat pw2-stock-post-frames/mezz-config-native.failed) ($run)"
  for file in mezz-config-native-manifest.tsv mezz-id-{zero,order,extremes}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native writer: $file ($run)"
  done
fi
if [[ "$configlib_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/configlib-native.failed ]] || fail "ConfigLib native writer failed: $(cat pw2-stock-post-frames/configlib-native.failed) ($run)"
  for file in configlib-native-manifest.tsv configlib-native-betterarcheology.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing ConfigLib native writer: $file ($run)"
  done
fi
if [[ "$glitchcore_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/glitchcore-native.failed ]] || fail "GlitchCore native writer failed: $(cat pw2-stock-post-frames/glitchcore-native.failed) ($run)"
  for file in glitchcore-config-{seasons,fertility}.{bin,sha256}; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing GlitchCore native writer: $file ($run)"
  done
fi
if [[ "$wither_native" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/wither-native.failed ]] || fail "Wither native writer failed: $(cat pw2-stock-post-frames/wither-native.failed) ($run)"
  for file in wither-native-manifest.tsv wither-{map-false,map-true,world}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing Wither native writer: $file ($run)"
  done
fi
if [[ "$bagus_play" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/bagus-play.failed ]] || fail "Bagus writer failed: $(cat pw2-stock-post-frames/bagus-play.failed) ($run)"
  compgen -G 'pw2-stock-post-frames/bagus-play-*.bin' >/dev/null || fail "Bagus writer fixture missing: $run"
fi
if [[ "$cei_edits" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/cei-edits.failed && -s pw2-stock-post-frames/cei-edit-samples.tsv ]] ||
    fail "Missing or failed CEI edit writer fixtures ($run)"
fi
if [[ "$bagus_item_dialog" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/bagus-item-dialog.failed ]] || fail "Bagus item writer failed: $(cat pw2-stock-post-frames/bagus-item-dialog.failed) ($run)"
  for file in bagus-item-dialog-empty.bin bagus-item-dialog-vanilla-nbt.bin bagus-item-dialog-mod-item.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing Bagus item writer: $file ($run)"
  done
fi
if [[ "$command_catalog" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/command-argument-catalog.failed ]] || fail "Command argument catalog failed: $(cat pw2-stock-post-frames/command-argument-catalog.failed) ($run)"
  for file in command-argument-catalog.tsv command-arguments-puffish.bin command-arguments-puffish.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing command evidence: $file ($run)"
  done
fi
if [[ "$full_login" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/full-login.failed ]] || fail "Native Login fixture failed: $(cat pw2-stock-post-frames/full-login.failed) ($run)"
  for file in clientbound-login.bin clientbound-login-death.bin clientbound-login-dimension.nbt clientbound-login.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native Login evidence: $file ($run)"
  done
fi
if [[ "$remaining_commands" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/remaining-commands.failed ]] || fail "Remaining commands fixture failed: $(cat pw2-stock-post-frames/remaining-commands.failed) ($run)"
  [[ -s pw2-stock-post-frames/remaining-commands.tsv ]] && compgen -G 'pw2-stock-post-frames/remaining-command-*.bin' >/dev/null ||
    fail "Missing remaining command evidence: $run"
fi
if [[ "$forge_config_queue" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/forge-config-queue.failed ]] || fail "Native Forge config queue failed: $(cat pw2-stock-post-frames/forge-config-queue.failed) ($run)"
  for file in forge-config-queue.tsv forge-config-queue-summary.tsv forge-config-queue-data.bin early-fml-display.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing Forge config queue evidence: $file ($run)"
  done
fi
if [[ "$toms_config_view" == 1 ]]; then
  grep -Eq '^[a-f0-9]{64}$' pw2-stock-post-frames/toms-config-loaded.sha256 ||
    fail "Missing or invalid original Tom’s config projection: $run"
fi
if [[ "$corpse_config_view" == 1 ]]; then
  grep -Eq '^[a-f0-9]{64}$' pw2-stock-post-frames/corpse-config-loaded.sha256 ||
    fail "Missing or invalid original Corpse config projection: $run"
fi
if [[ "$quarryplus_config_view" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/quarryplus-config.failed ]] ||
    fail "QuarryPlus native config capture failed: $(cat pw2-stock-post-frames/quarryplus-config.failed) ($run)"
  grep -Eq '^[a-f0-9]{64}$' pw2-stock-post-frames/quarryplus-config-loaded.sha256 ||
    fail "Missing or invalid original QuarryPlus config projection: $run"
fi
if [[ "$lrt_config_view" == 1 ]]; then
  grep -Eq '^[a-f0-9]{64}$' pw2-stock-post-frames/lrt-config-loaded.sha256 ||
    fail "Missing or invalid original LR Tactical config projection: $run"
fi
if [[ "$undergarden_crit" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/undergarden-crit.failed ]] ||
    fail "Undergarden original writer failed: $(cat pw2-stock-post-frames/undergarden-crit.failed) ($run)"
  [[ -s pw2-stock-post-frames/undergarden-crit-native.tsv ]] ||
    fail "Missing Undergarden native pulse sample: $run"
fi
if [[ "$enchantment" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/enchantment.failed ]] || fail "Native enchantment failed: $(cat pw2-stock-post-frames/enchantment.failed) ($run)"
  for file in enchantment-{authority,samples}.tsv enchantment-{aqua-affinity,create-capacity}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing enchantment evidence: $file ($run)"
  done
fi
if [[ "$entity_type" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/entity-type.failed ]] || fail "Native entity type failed: $(cat pw2-stock-post-frames/entity-type.failed) ($run)"
  for file in pw2-entity-type-{authority,samples}.tsv pw2-entity-type-data.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing entity type evidence: $file ($run)"
  done
fi
if [[ "$mob_effect" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/mob-effect.failed ]] || fail "Native mob effect failed: $(cat pw2-stock-post-frames/mob-effect.failed) ($run)"
  for file in pw2-mob-effect-{authority,samples}.tsv pw2-mob-effect-data.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing mob effect evidence: $file ($run)"
  done
fi
if [[ "$throwable_type" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/throwable-type.failed ]] || fail "Native throwable type failed: $(cat pw2-stock-post-frames/throwable-type.failed) ($run)"
  for file in throwable-type-{authority,samples}.tsv throwable-type-pack-sync.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing throwable type evidence: $file ($run)"
  done
fi
if [[ "$dwarf_rabbit_variant" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/tf-dwarf-rabbit-variant.failed ]] || fail "Native dwarf rabbit variants failed: $(cat pw2-stock-post-frames/tf-dwarf-rabbit-variant.failed) ($run)"
  for file in tf-dwarf-rabbit-variants.tsv tf-dwarf-rabbit-{brown,dutch,white}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing dwarf rabbit evidence: $file ($run)"
  done
fi
if [[ "$entity_data_serializer" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/entity-data-serializer.failed ]] || fail "Native entity serializer registry failed: $(cat pw2-stock-post-frames/entity-data-serializer.failed) ($run)"
  for file in pw2-entity-serializer-{authority,samples}.tsv pw2-entity-serializer-data.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing entity serializer evidence: $file ($run)"
  done
fi
if [[ "$block_catalog" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/block-catalog.failed ]] || fail "Native block catalog failed: $(cat pw2-stock-post-frames/block-catalog.failed) ($run)"
  for file in block-catalog-{authority,samples,state-map}.tsv block-catalog-{stairs,vault-first,vault-second,basket}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing block catalog evidence: $file ($run)"
  done
fi
if [[ "$particle_type" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/particle-type.failed ]] || fail "Native particle type failed: $(cat pw2-stock-post-frames/particle-type.failed) ($run)"
  for file in particle-type-{authority,samples}.tsv particle-type-{flame,dust,air-flow}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing particle evidence: $file ($run)"
  done
fi
if [[ "$tf_tiny_bird_variant" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/tf-tiny-bird-variant.failed ]] || fail "Native tiny bird variants failed: $(cat pw2-stock-post-frames/tf-tiny-bird-variant.failed) ($run)"
  for file in tf-tiny-bird-variants.tsv tf-tiny-bird-{blue,brown,gold,red}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing tiny bird evidence: $file ($run)"
  done
fi
if [[ "$painting_variant" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/painting-variant.failed ]] || fail "Native painting variants failed: $(cat pw2-stock-post-frames/painting-variant.failed) ($run)"
  for file in pw2-painting-variants.tsv pw2-painting-variant-data.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing painting variant evidence: $file ($run)"
  done
fi
if [[ "$aether_advancement_sound" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/aether-advancement-sound.failed ]] || fail "Native Aether selector failed: $(cat pw2-stock-post-frames/aether-advancement-sound.failed) ($run)"
  for file in aether-advancement-sound-{authority,cases}.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing Aether evidence: $file ($run)"
  done
fi
if [[ "$recipe_serializer" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/recipe-serializer.failed ]] || fail "Native recipe serializer failed: $(cat pw2-stock-post-frames/recipe-serializer.failed) ($run)"
  for file in recipe-serializer-{authority,samples}.tsv recipe-serializer-stonecutting.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing recipe serializer evidence: $file ($run)"
  done
fi
if [[ "$lrt_melee" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/lrt-melee.failed ]] || fail "Native LR Tactical sample failed: $(cat pw2-stock-post-frames/lrt-melee.failed) ($run)"
  for file in lrt-melee-authority.tsv lrt-pack-sync.bin lrt-melee-summary.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing LR Tactical evidence: $file ($run)"
  done
fi
if [[ "$ae_keys" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/ae-keys.failed ]] || fail "Native AE2 keys sample failed: $(cat pw2-stock-post-frames/ae-keys.failed) ($run)"
  for file in ae-key-authority.tsv ae-key-samples.tsv ae-key-{item,fluid}.bin ae-stack-{item,fluid,empty}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing AE2 key evidence: $file ($run)"
  done
fi
if [[ "$tf_enforcement" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/tf-enforcement.failed ]] || fail "Native Twilight enforcement sample failed: $(cat pw2-stock-post-frames/tf-enforcement.failed) ($run)"
  for file in tf-enforcement-authority.tsv tf-enforcement-restrictions.tsv twilight-registries.nbt; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing Twilight enforcement evidence: $file ($run)"
  done
fi
if [[ "$menu_types" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/menu-types.failed ]] || fail "Native menu type sample failed: $(cat pw2-stock-post-frames/menu-types.failed) ($run)"
  for file in menu-types-authority.tsv menu-types-samples.tsv menu-types-bodies.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing menu type evidence: $file ($run)"
  done
fi
if [[ "$augments" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/augments.failed ]] || fail "Native Backpacked augment sample failed: $(cat pw2-stock-post-frames/augments.failed) ($run)"
  for file in augment-authority.tsv augment-samples.tsv \
      augment-{empty,farmhand,funnelling,giant,hopper_bridge,imbued_hide,immortal,lightweaver,lootbound,quiverlink,recall,reforge,seedflow}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing Backpacked augment evidence: $file ($run)"
  done
fi
if [[ "$block_entities" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/block-entities.failed ]] || fail "Native block entity sample failed: $(cat pw2-stock-post-frames/block-entities.failed) ($run)"
  for file in block-entity-type-authority.tsv block-entity-writer-evidence.tsv block-entity-{chest,vault}-{data,chunk}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing block entity evidence: $file ($run)"
  done
fi
if [[ "$item_potion" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/item-potion.failed ]] || fail "Item or potion capture failed: $(cat pw2-stock-post-frames/item-potion.failed) ($run)"
  for file in item-authority.tsv potion-authority.tsv stock-inventory.tsv stock-inventory-{content,empty,cursor,modded,damaged,basket,shulker,potion-vanilla,potion-modded,potion-empty}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native item/potion evidence: $file ($run)"
  done
fi
if [[ "$mob_types" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/mob-types.failed ]] || fail "Mob metadata failed: $(cat pw2-stock-post-frames/mob-types.failed) ($run)"
  for file in moa-types.tsv villager-types.tsv villager-professions.tsv villager-data.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing native mob records: $file ($run)"
  done
fi
if [[ "$stock_sound" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/stock-sound.failed ]] || fail "Stock sound writer failed: $(cat pw2-stock-post-frames/stock-sound.failed) ($run)"
  for file in stock-sound-authority.tsv stock-sound.tsv stock-sound-{entity,position}-{registered,inline}.bin; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing stock sound file: $file ($run)"
  done
fi
if [[ "$stock_command_tree" == 1 ]]; then
  [[ ! -f pw2-stock-post-frames/stock-command-tree.failed ]] || fail "Stock command writer failed: $(cat pw2-stock-post-frames/stock-command-tree.failed) ($run)"
  for file in stock-command-tree.bin stock-command-tree.tsv; do
    [[ -s "pw2-stock-post-frames/$file" ]] || fail "Missing stock command file: $file ($run)"
  done
fi
printf '%s\n' "$run"
