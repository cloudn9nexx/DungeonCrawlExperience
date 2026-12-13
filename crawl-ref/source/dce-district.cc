/**
 * @file
 * @brief Major floors and their districts.
 *
 * The Dungeon branch is divided into major floors of three tactical maps
 * each (D:1-3 is Floor 1, D:4-6 Floor 2, and so on). Every map is a
 * district with its own population, layout, terrain, resources, safe room
 * and neighborhood boss. Moving between the maps of one floor is travel
 * between neighbouring districts; only the last district's stairwell is a
 * descent to the next major floor.
 *
 * The district plan for a game is chosen once (from the level-generation
 * random stream, so seeded games repeat it) and kept in you.props. Each
 * level keeps its own boss and cleared state in env.properties; the global
 * record (for the hero panel and floor summaries) is in you.props.
 *
 * District populations replenish over time until the neighborhood boss
 * falls; after that nothing new arrives, but survivors remain.
**/

#include "AppHdr.h"

#include "dsystem.h"
#include "mon-book.h"
#include "mon-info.h"
#include "mon-explode.h"

#include <algorithm>

#include "act-iter.h"
#include "attitude-change.h"
#include "branch.h"
#include "coordit.h"
#include "cloud.h"
#include "dungeon.h"
#include "env.h"
#include "item-name.h"
#include "item-prop.h"
#include "items.h"
#include "makeitem.h"
#include "mapdef.h"
#include "maps.h"
#include "message.h"
#include "mgen-data.h"
#include "mon-gear.h"
#include "mon-death.h"
#include "mon-pick.h"
#include "mon-place.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "random.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "rltiles/tiledef-dngn.h"
#include "view.h"

#define BOSSES_KEY      "dce_boss_names"    // hash district key -> boss name
#define CLEARED_KEY     "dce_cleared"       // hash district key -> turn cleared
#define VISITED_KEY     "dce_visited"       // hash "D:n" -> turn first entered
#define LVL_BOSS_MID    "dce_boss_mid"
#define LVL_CLEARED     "dce_level_cleared"
#define LVL_POP         "dce_initial_pop"
#define LVL_LAST_SPAWN  "dce_last_spawn"
#define MON_BOSS_RANK   "dce_boss_rank"
#define MON_DISTRICT    "dce_district_born"
#define MON_SEEN_KEY    "dce_boss_seen"


enum dress_type
{
    DRESS_NONE,
    DRESS_WARREN,     // cramped rooms, extra doors, rubbish
    DRESS_BURROW,     // dirt, roots
    DRESS_FUNGAL,     // fungus clumps, glowing mould
    DRESS_GRAVES,     // statues, scattered bones
    DRESS_FLOODED,    // standing water everywhere
    DRESS_SCRAP,      // metal floors, wreckage
    DRESS_HIVE,       // wax and mud
    DRESS_RUINS,      // broken masonry, trees
};

struct district_def
{
    const char *id;
    const char *name;
    const char *arrival;      // what the crawler sees on arrival
    int floor_min, floor_max;
    vector<pair<monster_type, int>> pop;
    vector<monster_type> bosses;
    const char *boss_title;
    vector<const char *> layouts;
    dress_type dress;
    tileidx_t floor_tile, wall_tile;
    vector<monster_type> strays;   // companion candidates, found calm
    vector<const char *> locations; // constituent location vaults
    vector<pair<object_class_type, int>> resources;
};

// Population weights are for the district's own floor; the first district
// of each floor leans on the weaker half of the list.
static const vector<district_def> districts =
{
    // ---- Floor 1: underground survival, local territories --------------
    { "warrens", "Goblin Warrens",
      "Low tunnels, smoke and the smell of cooking. Goblinoids hold these rooms.",
      1, 1,
      { { MONS_GOBLIN, 30 }, { MONS_KOBOLD, 25 }, { MONS_HOBGOBLIN, 20 },
        { MONS_GNOLL, 10 }, { MONS_JACKAL, 6 }, { MONS_RAT, 6 },
        { MONS_KOBOLD_BRIGAND, 3 }, { MONS_GNOLL_SERGEANT, 2 } },
      { MONS_HOBGOBLIN, MONS_GNOLL_SERGEANT, MONS_KOBOLD_BRIGAND },
      "Boss of the Warrens",
      { "layout_rooms", "layout_basic", "layout_misc_corridors" },
      DRESS_WARREN, TILE_FLOOR_PEBBLE_BROWN, TILE_WALL_BRICK_DARK_2,
      { MONS_JACKAL },
      { },
      { { OBJ_MISCELLANY, MISC_TRAP_KIT }, { OBJ_POTIONS, POT_CURING } } },

    { "burrows", "Vermin Burrows",
      "Earthen runs and nests. Everything here bites, and most of it is hungry.",
      1, 1,
      { { MONS_RAT, 25 }, { MONS_JACKAL, 25 }, { MONS_QUOKKA, 12 },
        { MONS_BAT, 12 }, { MONS_RIVER_RAT, 10 }, { MONS_ADDER, 8 },
        { MONS_BALL_PYTHON, 6 }, { MONS_FRILLED_LIZARD, 6 },
        { MONS_KOMODO_DRAGON, 6 }, { MONS_HOUND, 4 } },
      { MONS_HOUND, MONS_KOMODO_DRAGON, MONS_RIVER_RAT },
      "Alpha of the Burrows",
      { "layout_caves", "layout_cave_pods", "layout_cellular_growth" },
      DRESS_BURROW, TILE_FLOOR_DIRT, TILE_WALL_LAIR,
      { MONS_JACKAL, MONS_QUOKKA, MONS_HOUND, MONS_RAT },
      { "crawler_region_overgrown_ruins" },
      { { OBJ_MISCELLANY, MISC_BONDING_TREAT },
        { OBJ_MISCELLANY, MISC_BONDING_TREAT } } },

    { "grotto", "Mushroom Grotto",
      "Damp caverns lit by glowing mould. Some of the fungus is watching you.",
      1, 2,
      { { MONS_DART_SLUG, 20 }, { MONS_BURSTSHROOM, 26 }, { MONS_SLEEPCAP, 14 },
        { MONS_ENDOPLASM, 12 }, { MONS_TOADSTOOL, 10 },
        { MONS_CAUSTIC_SPORANGIUM, 6 },
        { MONS_QUOKKA, 6 }, { MONS_OKLOB_SAPLING, 3 } },
      { MONS_WANDERING_MUSHROOM },
      "Sovereign of the Grotto",
      { "layout_cave_shapes", "layout_chambers", "layout_cave_pods" },
      DRESS_FUNGAL, TILE_FLOOR_MOSS, TILE_WALL_STONE_MOSSY,
      { MONS_QUOKKA },
      { "crawler_region_fungal_cavern" },
      { { OBJ_POTIONS, POT_CURING }, { OBJ_POTIONS, POT_HEAL_WOUNDS } } },

    { "boneyard", "Bone Yard",
      "Old graves, broken statues and things that will not stay buried.",
      1, 1,
      { { MONS_ZOMBIE, 30 }, { MONS_RAT, 12 }, { MONS_BAT, 10 },
        { MONS_SOUL_WISP, 10 }, { MONS_NECROPHAGE, 6 },
        { MONS_BURIAL_ACOLYTE, 5 }, { MONS_LAUGHING_SKULL, 3 } },
      { MONS_BURIAL_ACOLYTE, MONS_NECROPHAGE },
      "Keeper of the Bone Yard",
      { "layout_catacombs", "layout_gridlike", "layout_small_grid" },
      DRESS_GRAVES, TILE_FLOOR_CRYPT, TILE_WALL_CATACOMBS,
      { },
      { },
      { { OBJ_SCROLLS, SCR_SPELL }, { OBJ_BOOKS, 0 }, { OBJ_POTIONS, POT_HEAL_WOUNDS } } },

    { "drains", "Flooded Drains",
      "Brick channels half full of black water. Something splashes out of sight.",
      1, 2,
      { { MONS_RIVER_RAT, 20 }, { MONS_RAT, 15 }, { MONS_BULLFROG, 25 }, { MONS_ADDER, 8 }, { MONS_ELECTRIC_EEL, 8 },
        { MONS_WATER_MOCCASIN, 4 }, { MONS_BAT, 8 } },
      { MONS_BULLFROG, MONS_WATER_MOCCASIN },
      "Lord of the Drains",
      { "layout_cave_pools", "layout_rooms", "layout_honeycomb" },
      DRESS_FLOODED, TILE_FLOOR_MUD, TILE_WALL_BRICK_DARK_4,
      { MONS_RIVER_RAT },
      { "crawler_region_flooded_concourse" },
      { { OBJ_MISCELLANY, MISC_TRAP_KIT }, { OBJ_POTIONS, POT_CURING } } },

    // ---- Floor 2: more dangerous territories, roaming bosses, gold -----
    { "orchold", "Orc Stronghold",
      "Palisades and war banners. Orcs patrol in squads and they hoard gold.",
      2, 3,
      { { MONS_ORC, 30 }, { MONS_ORC_WARRIOR, 12 }, { MONS_ORC_WIZARD, 10 },
        { MONS_ORC_PRIEST, 8 }, { MONS_HOBGOBLIN, 10 }, { MONS_GOBLIN, 8 },
        { MONS_WARG, 4 }, { MONS_OGRE, 2 } },
      { MONS_ORC_KNIGHT, MONS_ORC_WARRIOR },
      "Warlord of the Stronghold",
      { "layout_basic", "layout_rooms", "layout_overlapping_boxes" },
      DRESS_RUINS, TILE_FLOOR_ORC, TILE_WALL_ORC,
      { MONS_WARG },
      { },
      { { OBJ_GOLD, 0 }, { OBJ_GOLD, 0 }, { OBJ_MISCELLANY, MISC_TRAP_KIT } } },

    { "hunt", "Gnoll Hunting Grounds",
      "Open caverns and bone-strewn kill sites. The hunters move in packs.",
      2, 2,
      { { MONS_GNOLL, 30 }, { MONS_GNOLL_BOUDA, 12 }, { MONS_JACKAL, 12 },
        { MONS_HOUND, 12 }, { MONS_GNOLL_SERGEANT, 8 }, { MONS_WOLF, 8 },
        { MONS_HOG, 5 }, { MONS_BLACK_BEAR, 3 } },
      { MONS_GNOLL_SERGEANT, MONS_BLACK_BEAR },
      "Huntmaster",
      { "layout_cave_shapes", "layout_caves", "layout_layer_cave" },
      DRESS_BURROW, TILE_FLOOR_GRASS, TILE_WALL_LAIR,
      { MONS_HOUND, MONS_WOLF, MONS_HOG },
      { "crawler_region_overgrown_ruins" },
      { { OBJ_MISCELLANY, MISC_BONDING_TREAT }, { OBJ_GOLD, 0 } } },

    { "hive", "Insect Hive",
      "Waxy walls hum with wings. The floor crunches underfoot.",
      2, 3,
      { { MONS_KILLER_BEE, 25 }, { MONS_BOMBARDIER_BEETLE, 15 },
        { MONS_SCORPION, 12 }, { MONS_VAMPIRE_MOSQUITO, 12 },
        { MONS_HORNET, 6 }, { MONS_JUMPING_SPIDER, 4 }, { MONS_REDBACK, 2 } },
      { MONS_QUEEN_BEE },
      "Queen of the Hive",
      { "layout_chambers", "layout_cellular_growth", "layout_cave_pods" },
      DRESS_HIVE, TILE_FLOOR_SPIDER, TILE_WALL_WAX,
      { },
      { },
      { { OBJ_POTIONS, POT_CURING }, { OBJ_GOLD, 0 } } },

    { "catacombs", "Catacombs",
      "Long galleries of niches. The dead here were buried with their valuables.",
      2, 3,
      { { MONS_ZOMBIE, 22 }, { MONS_WIGHT, 15 }, { MONS_NECROPHAGE, 12 },
        { MONS_MUMMY, 10 }, { MONS_PHANTOM, 8 }, { MONS_BURIAL_ACOLYTE, 10 },
        { MONS_LAUGHING_SKULL, 6 }, { MONS_BOG_BODY, 2 } },
      { MONS_WIGHT, MONS_MUMMY },
      "Lord of the Catacombs",
      { "layout_catacombs", "layout_regular_city", "layout_grid_maze" },
      DRESS_GRAVES, TILE_FLOOR_TOMB, TILE_WALL_UNDEAD,
      { },
      { },
      { { OBJ_GOLD, 0 }, { OBJ_GOLD, 0 }, { OBJ_SCROLLS, SCR_SPELL } } },

    { "scrapyard", "Scrapyard",
      "Heaps of salvage and the whine of servos. Scavengers fight over the scraps.",
      2, 3,
      { { MONS_SCRAP_DRONE, 25 }, { MONS_DESPERATE_CRAWLER, 15 },
        { MONS_SHREDDER_BOT, 10 }, { MONS_GLOWING_MUTANT, 10 },
        { MONS_SENTRY_TURRET, 6 }, { MONS_RAT, 12 }, { MONS_RIVER_RAT, 8 } },
      { MONS_SHREDDER_BOT },
      "Scrap King",
      { "layout_gridlike", "layout_long_grid", "layout_loops_corners" },
      DRESS_SCRAP, TILE_FLOOR_IRON, TILE_METAL_WALL_WORKSHOP,
      { },
      { "crawler_region_scrapyard", "crawler_region_abandoned_lab" },
      { { OBJ_MISCELLANY, MISC_TRAP_KIT }, { OBJ_MISCELLANY, MISC_TRAP_KIT },
        { OBJ_GOLD, 0 } } },

    { "raiders", "Raider Territory",
      "Barricades and burnt camps. Other crawlers decided robbery beats starving.",
      2, 3,
      { { MONS_DESPERATE_CRAWLER, 30 }, { MONS_GLOWING_MUTANT, 15 },
        { MONS_GNOLL, 10 }, { MONS_KOBOLD_BRIGAND, 10 }, { MONS_HOUND, 10 },
        { MONS_MUTANT_HULK, 3 } },
      { MONS_RAIDER_CHIEF },
      "Raider Boss",
      { "layout_basic", "layout_misc_corridors", "layout_chaotic_city" },
      DRESS_RUINS, TILE_FLOOR_COBBLE_BLOOD, TILE_WALL_BRICK_GRAY,
      { MONS_HOUND },
      { "crawler_region_raider_camp" },
      { { OBJ_GOLD, 0 }, { OBJ_GOLD, 0 } } },

    // ---- Floor 3: inhabited ruins and settlements, factions ------------
    { "settlement", "Crawler Settlement",
      "Walls of salvage around a market. People live here, and they are armed.",
      3, 3,
      { { MONS_DESPERATE_CRAWLER, 25 }, { MONS_GLOWING_MUTANT, 15 },
        { MONS_ORC_WARRIOR, 10 }, { MONS_GNOLL_SERGEANT, 10 },
        { MONS_HOUND, 10 }, { MONS_MUTANT_HULK, 5 } },
      { MONS_RAIDER_CHIEF },
      "Raider Boss",
      { "layout_regular_city", "layout_basic" },
      DRESS_RUINS, TILE_FLOOR_SANDSTONE, TILE_WALL_SANDSTONE,
      { MONS_HOUND },
      { "crawler_region_settlement" },
      { { OBJ_GOLD, 0 }, { OBJ_GOLD, 0 } } },

    { "ruins", "Sunken Ruins",
      "Collapsed halls of somebody's city. Ogres and worse have moved in.",
      3, 4,
      { { MONS_OGRE, 15 }, { MONS_ORC_WARRIOR, 15 }, { MONS_CENTAUR, 10 },
        { MONS_HOBGOBLIN, 10 }, { MONS_GNOLL_SERGEANT, 10 }, { MONS_YAKTAUR, 5 },
        { MONS_TWO_HEADED_OGRE, 4 }, { MONS_TROLL, 3 }, { MONS_WARG, 8 } },
      { MONS_TWO_HEADED_OGRE, MONS_OGRE },
      "Tyrant of the Ruins",
      { "layout_irregular_city", "layout_chaotic_city", "layout_stronghold" },
      DRESS_RUINS, TILE_FLOOR_SPROUTING_RUIN, TILE_WALL_STONE_GRAY,
      { MONS_WARG },
      { "crawler_region_overgrown_ruins" },
      { { OBJ_GOLD, 0 }, { OBJ_SCROLLS, SCR_SPELL }, { OBJ_BOOKS, 0 } } },

    { "warcamp", "Orc Warcamp",
      "A fortified camp under one banner. Its warlord rules this floor.",
      3, 4,
      { { MONS_ORC_WARRIOR, 20 }, { MONS_ORC, 20 }, { MONS_ORC_PRIEST, 10 },
        { MONS_ORC_WIZARD, 10 }, { MONS_ORC_KNIGHT, 6 }, { MONS_OGRE, 8 },
        { MONS_WARG, 10 } },
      { MONS_ORC_KNIGHT },
      "Captain of the Warcamp",
      { "layout_stronghold", "layout_irregular_city", "layout_basic" },
      DRESS_RUINS, TILE_FLOOR_ORC, TILE_WALL_ORC,
      { MONS_WARG },
      { },
      { { OBJ_GOLD, 0 }, { OBJ_GOLD, 0 } } },

    // ---- Floors 4-5: deeper districts on the engine's own populations ---
    { "depths", "Collapsed Galleries", "Old mine galleries, shored up badly.",
      4, 5, { }, { }, "Overseer of the Galleries",
      { "layout_layer_cave", "layout_cave_shapes", "layout_roguey" },
      DRESS_NONE, TILE_FLOOR_GREY_DIRT_B, TILE_WALL_STONE_DARK, { }, { }, { } },
    { "halls", "Drowned Halls", "Pillared halls with standing water.",
      4, 5, { }, { }, "Master of the Halls",
      { "layout_big_octagon", "layout_cross", "layout_overlapping_boxes" },
      DRESS_FLOODED, TILE_FLOOR_MARBLE, TILE_WALL_MARBLE, { }, { }, { } },
    { "forges", "Ember Forges", "Cold forges and slag heaps.",
      4, 5, { }, { }, "Forgemaster",
      { "layout_gridville", "layout_small_grid", "layout_long_grid" },
      DRESS_SCRAP, TILE_FLOOR_VOLCANIC, TILE_WALL_STONE_SCORCHED, { }, { }, { } },
};

static const district_def *_find_district(const string &id)
{
    for (const auto &d : districts)
        if (id == d.id)
            return &d;
    return nullptr;
}

static bool _district_game()
{
    return !crawl_state.game_is_arena() && !crawl_state.game_is_sprint()
           && !crawl_state.game_is_tutorial() && !crawl_state.game_is_descent();
}

// ---------------------------------------------------------------------------
// Which district a map is (the world record, dce-world.cc)
// ---------------------------------------------------------------------------

vector<string> dce_districts_for_floor(int floor)
{
    vector<string> out;
    for (const auto &d : districts)
        if (floor >= d.floor_min && floor <= d.floor_max)
            out.push_back(d.id);
    return out;
}

int dce_district_terrain(const string &id)
{
    const district_def *d = _find_district(id);
    if (!d)
        return TERRAIN_CAVE;
    switch (d->dress)
    {
    case DRESS_FLOODED: return TERRAIN_WET;
    case DRESS_WARREN:
    case DRESS_RUINS:
    case DRESS_SCRAP:   return TERRAIN_BUILT;
    case DRESS_BURROW:
    case DRESS_HIVE:    return TERRAIN_BURROW;
    default:            return TERRAIN_CAVE;
    }
}

string dce_district_display_name(const string &id)
{
    const district_def *d = _find_district(id);
    return d ? string("the ") + d->name : id;
}

static const district_def *_district_for(const level_id &lid)
{
    if (!_district_game())
        return nullptr;
    const int m = dce_world_map(lid);
    return m < 0 ? nullptr : _find_district(dce_map_district(m));
}

int dce_floor_of(const level_id &lid)
{
    const int m = dce_world_map(lid);
    return m < 0 || !_district_game() ? 0 : dce_map_floor(m);
}

int dce_floor_here()
{
    return dce_floor_of(level_id::current());
}

// How far into its floor a map lies (0-2): its local difficulty.
static int _tier(const level_id &lid)
{
    const int m = dce_world_map(lid);
    return m < 0 ? 0 : dce_map_tier(m);
}

static int _flags(const level_id &lid)
{
    const int m = dce_world_map(lid);
    return m < 0 ? 0 : dce_map_flags(m);
}

static string _district_key(const level_id &lid)
{
    const int m = dce_world_map(lid);
    return m < 0 ? "" : dce_map_district_key(m);
}

// Floor 1 is introductory: packs there are small (at most one follower near
// the landing point, up to three in its far reaches).
int dce_band_cap()
{
    const level_id here = level_id::current();
    if (dce_floor_of(here) != 1)
        return 99;
    return 1 + _tier(here);
}

bool dce_district_level(const level_id &lid)
{
    return _district_for(lid) != nullptr;
}

bool dce_in_district()
{
    return dce_district_level(level_id::current());
}

string dce_district_id(const level_id &lid)
{
    const district_def *d = _district_for(lid);
    return d ? d->id : "";
}

string dce_district_name(const level_id &lid)
{
    const district_def *d = _district_for(lid);
    return d ? d->name : "";
}

string dce_place_label(bool terse)
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return "";
    const int floor = dce_floor_of(here);
    if (terse)
        return make_stringf("F%d %s", floor, d->name);
    return make_stringf("Floor %d · %s", floor, d->name);
}

/// How an entrance reads inside the districts (passages between maps,
/// stairwells between floors). Empty for anything else.
string dce_stair_description(const coord_def &pos)
{
    if (!dce_in_district())
        return "";
    return dce_passage_description(pos);
}

// ---------------------------------------------------------------------------
// Generation: monsters
// ---------------------------------------------------------------------------

static bool _pickable(monster_type mt, monster_type kind)
{
    if (kind == RANDOM_MOBILE_MONSTER && mons_class_is_stationary(mt))
        return false;
    if (kind == RANDOM_BANDLESS_MONSTER && mt == MONS_GNOLL_SERGEANT)
        return false;
    return true;
}

// Whether ordinary DCSS generation puts this creature in the Dungeon by the
// given depth (an introductory floor holds only those).
static bool _dungeon_native_by(monster_type mt, int depth)
{
    dce_raw_place_guard raw;
    for (int dep = 1; dep <= depth; ++dep)
        if (monster_probability(level_id(BRANCH_DUNGEON, dep), mt) > 0)
            return true;
    return false;
}

// Whether a creature belongs on an introductory floor's given map (0-2) at
// hit dice up to hd_cap: ordinary Dungeon fare by then, a plainly weak hitter,
// or a derived undead (a zombie takes a base suited to the level).
static bool _intro_ok(monster_type mt, int hd_cap, int map)
{
    if (mons_class_hit_dice(mt) > hd_cap)
        return false;
    if (mons_class_is_zombified(mt) || _dungeon_native_by(mt, hd_cap))
        return true;
    int dmg = 0;
    if (const monsterentry *me = get_monster_data(mt))
        for (const mon_attack_def &a : me->attack)
            dmg = max(dmg, a.damage);
    // A death burst counts as its average blast: a deep creature's 3d20 acid
    // charge is not an introductory hit however few hit dice it has.
    if (mon_explodes_on_death(mt))
    {
        const dice_def burst = mon_explode_dam(mt, mons_class_hit_dice(mt));
        dmg = max(dmg, burst.num * (burst.size + 1) / 2);
    }
    return dmg <= 4 + 2 * map;
}

// A mobile creature with venom, a death charge or a shock: on the map the
// crawler is dropped into, these give way to the district's other creatures
// (at generation, wandering spawns and replenishment alike); the district's
// other maps keep them.
static bool _arrival_hunter(monster_type mt)
{
    if (mons_class_is_stationary(mt))
        return false;
    if (mon_explodes_on_death(mt))
        return true;
    const monsterentry *me = get_monster_data(mt);
    if (!me)
        return false;
    for (const mon_attack_def &a : me->attack)
        if (a.flavour == AF_POISON || a.flavour == AF_POISON_STRONG
            || a.flavour == AF_POISON_PARALYSE || a.flavour == AF_ELEC)
        {
            return true;
        }
    for (const mon_spell_slot &slot : get_unique_spells(monster_info(mt)))
        for (spell_type sp : { SPELL_ELECTRICAL_BOLT, SPELL_LIGHTNING_BOLT,
                               SPELL_SHOCK, SPELL_CHAIN_LIGHTNING,
                               SPELL_ARCJOLT, SPELL_SPIT_POISON,
                               SPELL_POISON_ARROW, SPELL_STING })
        {
            if (slot.spell == sp)
                return true;
        }
    return false;
}

static monster_type _pick_from(const district_def &d, const level_id &lid,
                               monster_type kind)
{
    const bool arrival_map = dce_world_map(lid) == 0;
    // Maps near a floor's landing points are the gentlest: weaker half
    // weighted up.
    const bool first = _tier(lid) == 0;
    // Floor 1 is introductory: its maps hold creatures of HD 2/3/4 at most
    // that are ordinary Dungeon fare by then or plainly weak hitters (see
    // _intro_ok); the stronger members of a district live on deeper floors.
    const bool intro = dce_floor_of(lid) == 1;
    const int max_hd = 2 + _tier(lid);
    int total = 0;
    vector<pair<monster_type, int>> w;
    for (int pass = 0; pass < 2 && !total; ++pass)
    for (size_t i = 0; i < d.pop.size(); ++i)
    {
        if (!_pickable(d.pop[i].first, kind))
            continue;
        if (arrival_map && _arrival_hunter(d.pop[i].first))
            continue;
        if (!pass && intro
            && !_intro_ok(d.pop[i].first, max_hd, _tier(lid)))
        {
            continue;
        }
        int weight = d.pop[i].second;
        if (first && i >= d.pop.size() / 2)
            weight = max(1, weight / 2);
        // Floors above a district's home floor make its weak members rarer.
        if (dce_floor_of(lid) > d.floor_min && i < d.pop.size() / 3)
            weight = max(1, weight / 2);
        w.emplace_back(d.pop[i].first, weight);
        total += weight;
    }
    if (!total)
        return MONS_NO_MONSTER;
    int roll = random2(total);
    for (const auto &e : w)
    {
        if (roll < e.second)
            return e.first;
        roll -= e.second;
    }
    return w.back().first;
}

monster_type dce_district_pick(const level_id &place, monster_type kind)
{
    if (kind != RANDOM_MONSTER && kind != RANDOM_MOBILE_MONSTER
        && kind != RANDOM_BANDLESS_MONSTER)
    {
        return MONS_NO_MONSTER;
    }
    const district_def *d = _district_for(place);
    if (!d || d->pop.empty())
        return MONS_NO_MONSTER;
    return _pick_from(*d, place, kind);
}

// ---------------------------------------------------------------------------
// Generation: layout and terrain
// ---------------------------------------------------------------------------

const map_def *dce_district_layout()
{
    const district_def *d = _district_for(level_id::current());
    if (!d || d->layouts.empty())
        return nullptr;
    vector<const char *> names = d->layouts;
    shuffle_array(names);
    for (const char *n : names)
        if (const map_def *m = find_map_by_name(n))
            return m;
    return nullptr;
}

bool dce_district_rejects_primary(const map_def *vault)
{
    if (!vault || !dce_in_district())
        return false;
    // Whole-level maps would erase the district's own geography; ordinary
    // vaults stay as places inside it, but less often.
    return vault->orient == MAP_ENCOMPASS || one_chance_in(3);
}

static bool _open_floor(const coord_def &c)
{
    if (!in_bounds(c) || env.grid(c) != DNGN_FLOOR || map_masked(c, MMT_VAULT))
        return false;
    return true;
}

static bool _room_interior(const coord_def &c)
{
    if (!_open_floor(c))
        return false;
    for (adjacent_iterator ai(c); ai; ++ai)
        if (env.grid(*ai) != DNGN_FLOOR)
            return false;
    return true;
}

static void _scatter_feature(dungeon_feature_type feat, int count,
                             bool interior)
{
    for (int i = 0, tries = 0; i < count && tries < count * 60; ++tries)
    {
        const coord_def c = random_in_bounds();
        if (interior ? !_room_interior(c) : !_open_floor(c))
            continue;
        if (env.mgrid(c) != NON_MONSTER || env.igrid(c) != NON_ITEM)
            continue;
        env.grid(c) = feat;
        ++i;
    }
}

static void _scatter_item(object_class_type cls, int sub, int count)
{
    for (int i = 0, tries = 0; i < count && tries < count * 60; ++tries)
    {
        const coord_def c = random_in_bounds();
        if (!_open_floor(c))
            continue;
        int idx = items(false, cls, sub, env.absdepth0);
        if (idx == NON_ITEM)
            return;
        move_item_to_grid(&idx, c);
        ++i;
    }
}

void dce_district_dress()
{
    const district_def *d = _district_for(level_id::current());
    if (!d)
        return;

    switch (d->dress)
    {
    case DRESS_FLOODED:
        // Standing water across rooms and corridors (passable, so the
        // level stays connected), deeper pools only in open rooms.
        for (rectangle_iterator ri(1); ri; ++ri)
            if (_open_floor(*ri) && x_chance_in_y(2, 5))
                env.grid(*ri) = DNGN_SHALLOW_WATER;
        _scatter_feature(DNGN_DEEP_WATER, 25, true);
        break;
    case DRESS_GRAVES:
        _scatter_feature(DNGN_GRANITE_STATUE, 10 + random2(8), true);
        for (int i = 0; i < 12; ++i)
        {
            const coord_def c = random_in_bounds();
            if (_open_floor(c))
                env.pgrid(c) |= FPROP_OLD_BLOOD;
        }
        break;
    case DRESS_FUNGAL:
        for (rectangle_iterator ri(1); ri; ++ri)
            if (_open_floor(*ri) && one_chance_in(6))
                env.pgrid(*ri) |= one_chance_in(4) ? FPROP_GLOW_MOLD : FPROP_MOLD;
        _scatter_feature(DNGN_TREE, 15 + random2(15), true);
        break;
    case DRESS_BURROW:
        _scatter_feature(DNGN_TREE, 10 + random2(10), true);
        _scatter_feature(DNGN_SHALLOW_WATER, 20, false);
        break;
    case DRESS_RUINS:
        _scatter_feature(DNGN_TREE, 8 + random2(8), true);
        _scatter_feature(DNGN_GRANITE_STATUE, 4 + random2(4), true);
        break;
    case DRESS_SCRAP:
        _scatter_feature(DNGN_METAL_STATUE, 8 + random2(8), true);
        break;
    case DRESS_HIVE:
        _scatter_feature(DNGN_SHALLOW_WATER, 15, false);
        break;
    case DRESS_WARREN:
        _scatter_feature(DNGN_GRANITE_STATUE, 3, true);
        break;
    case DRESS_NONE:
        break;
    }

    // District resources lying about: supplies the locals use.
    for (const auto &r : d->resources)
    {
        if (r.first == OBJ_GOLD)
            _scatter_item(OBJ_GOLD, 0, 1 + random2(2));
        else if (r.first == OBJ_MISCELLANY && r.second == MISC_BONDING_TREAT)
        {
            for (int t = 0; t < 40; ++t)
            {
                const coord_def c = random_in_bounds();
                if (!_open_floor(c))
                    continue;
                copy_item_to_grid(dce_make_treat(1 + random2(2)), c);
                break;
            }
        }
        else if (r.first == OBJ_MISCELLANY && r.second == MISC_TRAP_KIT)
        {
            for (int t = 0; t < 40; ++t)
            {
                const coord_def c = random_in_bounds();
                if (!_open_floor(c))
                    continue;
                copy_item_to_grid(dce_make_trap_kit(1 + random2(2)), c);
                break;
            }
        }
        else if (r.first == OBJ_BOOKS)
        {
            // An old tome from DCE's catalogue: learned for good by anyone
            // who meets what it asks (dce_spell_learn_block).
            for (int t = 0; t < 40; ++t)
            {
                const coord_def c = random_in_bounds();
                if (!_open_floor(c))
                    continue;
                copy_item_to_grid(dce_make_tome(dce_pick_box_spell(0)), c);
                break;
            }
        }
        else if (r.first == OBJ_SCROLLS && r.second == SCR_SPELL)
        {
            for (int t = 0; t < 40; ++t)
            {
                const coord_def c = random_in_bounds();
                if (!_open_floor(c))
                    continue;
                copy_item_to_grid(dce_make_spell_scroll(
                    dce_pick_box_spell(0), 1), c);
                break;
            }
        }
        else
            _scatter_item(r.first, r.second, 1);
    }

    // Floor 1 teaches: each district hides a potion for one useful skill,
    // on its boss's ground or in its side area.
    if (dce_floor_here() == 1
        && (_flags(level_id::current()) & (WMAP_BOSS | WMAP_OPTIONAL)))
    {
        static const skill_type intro_skills[] =
        {
            SK_FIGHTING, SK_UNARMED_COMBAT, SK_DODGING, SK_STEALTH,
            SK_THROWING, SK_SPELLCASTING, SK_EVOCATIONS, SK_ARMOUR,
        };
        for (int t = 0; t < 60; ++t)
        {
            const coord_def c = random_in_bounds();
            if (!_open_floor(c))
                continue;
            copy_item_to_grid(dce_make_skill_potion(RANDOM_ELEMENT(intro_skills),
                                                    1), c);
            break;
        }
    }
}

bool dce_district_flavour(tile_flavour &flv)
{
    const district_def *d = _district_for(level_id::current());
    if (!d)
        return false;
    flv.floor = d->floor_tile;
    flv.wall = d->wall_tile;
    return true;
}

// ---------------------------------------------------------------------------
// Generation: constituent locations
// ---------------------------------------------------------------------------

static void _place_named(const char *name)
{
    const map_def *m = find_map_by_name(name);
    if (!m)
        return;
    const vault_placement *vp = dgn_place_map(m, true, false);
    if (!vp)
        dprf("dce: could not place %s", name);
}

static const vault_placement *_place_safe_room(const char *name)
{
    const map_def *m = find_map_by_name(name);
    if (!m)
        return nullptr;
    const vault_placement *vp = dgn_place_map(m, true, false);
    if (vp)
        dce_mark_safe_room(vp->pos, vp->pos + vp->size - 1);
    return vp;
}

void dce_district_place_vaults()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return;
    const int floor = dce_floor_of(here);
    const int flags = _flags(here);

    // Every map outside the dead-end locations has a safe room; Floors 2+
    // add merchants inside them; the settlement's guild hall has the
    // registrar where race and class are chosen.
    static const char *basic_rooms[] =
        { "dce_safe_room_den", "dce_safe_room_bunk", "dce_safe_room_cell" };
    static const char *market_rooms[] =
        { "dce_safe_room_market", "dce_safe_room_clinic" };

    if (!(flags & WMAP_OPTIONAL))
    {
        // The first room always has a guide on duty (the cell has none).
        // Merchants work out of the settlement's rooms, and anywhere from
        // Floor 2.
        if (floor >= 2 || string(d->id) == "settlement")
            _place_safe_room(RANDOM_ELEMENT(market_rooms));
        else
            _place_safe_room(basic_rooms[random2(2)]);
        if (floor == 1 && one_chance_in(3))
            _place_safe_room(RANDOM_ELEMENT(basic_rooms));
    }
    if (flags & WMAP_GUILD)
        _place_safe_room("dce_safe_room_guild");

    // Constituent locations: the settlement's own, and the side locations
    // off each floor. Their residents (mutants, hulks, raiders) are beyond
    // an introductory floor, so they start on Floor 2.
    // On Floor 1 the settlement is always there; labs, flooded concourses,
    // fungal caverns and ruins hold the side locations and, now and then,
    // the deeper maps of their districts.
    for (const char *loc : d->locations)
    {
        const bool settled = string(d->id) == "settlement";
        const bool chance = floor >= 2 ? one_chance_in(4)
                                       : _tier(here) >= 2 && one_chance_in(3);
        if (settled || (flags & WMAP_OPTIONAL) || chance)
            _place_named(loc);
    }

    // The System's challenge pylon: one map per floor offers it.
    if (flags & WMAP_PIT)
        _place_named("dce_challenge_pit");
}

// ---------------------------------------------------------------------------
// Bosses and their encounters
// ---------------------------------------------------------------------------

enum boss_rank
{
    RANK_NONE,
    RANK_NEIGHBORHOOD,
    RANK_BOROUGH,
    RANK_CITY,
    RANK_PROVINCE,
    RANK_COUNTRY,
};

const char *dce_boss_rank_name(int rank)
{
    switch (rank)
    {
    case RANK_NEIGHBORHOOD: return "neighborhood boss";
    case RANK_BOROUGH:      return "borough boss";
    case RANK_CITY:         return "city boss";
    case RANK_PROVINCE:     return "province boss";
    case RANK_COUNTRY:      return "country boss";
    default:                return "boss";
    }
}

int dce_boss_rank(const monster &mons)
{
    return mons.props.exists(MON_BOSS_RANK) ? mons.props[MON_BOSS_RANK].get_int()
                                            : RANK_NONE;
}

// How a boss uses what surrounds it.
enum encounter_type
{
    ENC_LEADER,   // followers rally to it, lose heart when it falls
    ENC_PACK,     // calls its pack across the map; the pack scatters after
    ENC_FUNGAL,   // fed by the organisms around it, wreathed in spores
    ENC_UNDEAD,   // raises the dead lying in its territory
    ENC_MECH,     // shielded by its turrets, shorted by water and lightning
    ENC_HIVE,     // workers keep coming out of the combs while it lives
};

struct encounter_def
{
    const char *district;
    encounter_type type;
    // Native characters who rule here, by first floor they may appear on.
    vector<pair<int, monster_type>> uniques;
    // What it keeps around it: organisms, devices, followers.
    vector<monster_type> retinue;
};

static const vector<encounter_def> encounters =
{
    { "warrens",   ENC_LEADER, { { 1, MONS_ROBIN }, { 1, MONS_IJYB },
                                 { 1, MONS_TERENCE } },
      { MONS_GOBLIN, MONS_HOBGOBLIN, MONS_KOBOLD } },
    { "burrows",   ENC_PACK,   { }, { MONS_JACKAL, MONS_RAT, MONS_QUOKKA } },
    { "grotto",    ENC_FUNGAL, { },
      { MONS_TOADSTOOL, MONS_BURSTSHROOM, MONS_OKLOB_SAPLING } },
    { "boneyard",  ENC_UNDEAD, { { 1, MONS_MENKAURE } },
      { MONS_ZOMBIE, MONS_SOUL_WISP } },
    { "drains",    ENC_PACK,   { { 2, MONS_PRINCE_RIBBIT } },
      { MONS_BULLFROG, MONS_RIVER_RAT } },
    { "orchold",   ENC_LEADER, { { 2, MONS_BLORKULA_THE_ORCULA } },
      { MONS_ORC, MONS_ORC_WARRIOR, MONS_ORC_PRIEST } },
    { "hunt",      ENC_PACK,   { { 2, MONS_GRUM } },
      { MONS_HOUND, MONS_JACKAL, MONS_GNOLL } },
    { "hive",      ENC_HIVE,   { }, { MONS_KILLER_BEE } },
    { "catacombs", ENC_UNDEAD, { { 3, MONS_JOSEPHINE } },
      { MONS_ZOMBIE, MONS_NECROPHAGE } },
    { "scrapyard", ENC_MECH,   { }, { MONS_SENTRY_TURRET, MONS_SCRAP_DRONE } },
    { "raiders",   ENC_LEADER, { { 2, MONS_PIKEL }, { 3, MONS_HAROLD } },
      { MONS_DESPERATE_CRAWLER, MONS_KOBOLD_BRIGAND, MONS_HOUND } },
    { "settlement", ENC_LEADER, { { 3, MONS_HAROLD } },
      { MONS_DESPERATE_CRAWLER, MONS_GLOWING_MUTANT } },
    { "ruins",     ENC_LEADER, { { 3, MONS_SNORG } },
      { MONS_OGRE, MONS_HOBGOBLIN, MONS_WARG } },
    { "warcamp",   ENC_LEADER, { { 3, MONS_URUG } },
      { MONS_ORC_WARRIOR, MONS_ORC_PRIEST, MONS_WARG } },
    { "forges",    ENC_MECH,   { }, { MONS_SENTRY_TURRET, MONS_SCRAP_DRONE } },
    { "halls",     ENC_PACK,   { }, { } },
    { "depths",    ENC_LEADER, { }, { } },
};

static const encounter_def *_encounter(const string &district)
{
    for (const auto &e : encounters)
        if (district == e.district)
            return &e;
    return nullptr;
}

static string _boss_name()
{
    static const char *a[] = { "Gr", "Sk", "Vor", "Mak", "Dr", "Ul", "Kre",
                               "Brax", "Th", "Nag", "Zil", "Ork", "Mur",
                               "Gast", "Fen", "Rok", "Sev", "Quill" };
    static const char *b[] = { "ub", "ash", "ek", "ox", "ull", "ina", "aro",
                               "et", "isk", "ug", "ra", "ond", "iv", "ak" };
    static const char *c[] = { "", "", "nak", "da", "gor", "mire", "tooth",
                               "rik", "a", "ius", "gut" };
    return string(RANDOM_ELEMENT(a)) + RANDOM_ELEMENT(b) + RANDOM_ELEMENT(c);
}

static monster *_place_near(monster_type mt, const coord_def &centre,
                            int radius, beh_type beh, int boss_mid)
{
    if (mt == MONS_NO_MONSTER)
        return nullptr;
    for (distance_iterator di(centre, true, true, radius); di; ++di)
    {
        if (!in_bounds(*di) || actor_at(*di)
            || !monster_habitable_grid(mt, *di)
            || feat_is_stair(env.grid(*di)) || dce_safe_room_at(*di))
        {
            continue;
        }
        mgen_data mg(mt);
        mg.pos = *di;
        mg.proximity = PROX_ANYWHERE;
        mg.behaviour = beh;
        mg.flags |= MG_FORCE_PLACE;
        if (mt == MONS_ZOMBIE)
            mg.base_type = coinflip() ? MONS_GOBLIN : MONS_RAT;
        monster *m = place_monster(mg, true);
        if (m && boss_mid)
            m->props["dce_retinue"] = boss_mid;
        return m;
    }
    return nullptr;
}

// Where a territory's boss keeps itself: open floor away from the map's
// entrances, or next to the stairwell it controls.
static coord_def _territory_spot(bool by_descent)
{
    vector<coord_def> entrances, descents;
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        if (feat_is_stair(env.grid(*ri)) || env.grid(*ri) == DNGN_STONE_ARCH)
            entrances.push_back(*ri);
        if (dce_descent_at(*ri))
            descents.push_back(*ri);
    }
    if (by_descent && !descents.empty())
    {
        for (distance_iterator di(descents[0], true, true, 5); di; ++di)
            if (_open_floor(*di) && !actor_at(*di) && grid_distance(*di, descents[0]) >= 2)
                return *di;
    }
    coord_def best;
    int best_d = -1;
    for (int t = 0; t < 400; ++t)
    {
        const coord_def c = random_in_bounds();
        if (!_room_interior(c) || actor_at(c) || dce_safe_room_at(c))
            continue;
        int d = 1000;
        for (const coord_def &e : entrances)
            d = min(d, grid_distance(c, e));
        if (d > best_d)
            best_d = d, best = c;
        if (best_d > 25)
            break;
    }
    return best;
}

// The boss for a district territory: a native character who rules here, if
// one fits the floor (and is not met yet), otherwise one of the district's
// boss kinds. Floor 1's are a new crawler's match.
static monster_type _choose_boss(const district_def &d, const level_id &here)
{
    const int floor = dce_floor_of(here);
    const int cap = 3 + _tier(here);
    if (const encounter_def *e = _encounter(d.id))
    {
        vector<monster_type> u;
        for (const auto &p : e->uniques)
        {
            if (p.first > floor || you.unique_creatures[p.second]
                || floor == 1 && mons_class_hit_dice(p.second) > cap)
            {
                continue;
            }
            u.push_back(p.second);
        }
        if (!u.empty() && x_chance_in_y(2, 3))
            return u[random2(u.size())];
    }
    vector<monster_type> ok;
    if (floor == 1)
    {
        for (monster_type b : d.bosses)
            if (_intro_ok(b, cap, _tier(here) + 1))
                ok.push_back(b);
        if (ok.empty())
        {
            int best = 0;
            for (const auto &e : d.pop)
            {
                const int hd = mons_class_hit_dice(e.first);
                if (hd >= best && !mons_class_is_stationary(e.first)
                    && !mons_class_is_zombified(e.first)
                    && _intro_ok(e.first, cap, _tier(here) + 1))
                {
                    if (hd > best)
                        ok.clear();
                    best = hd;
                    ok.push_back(e.first);
                }
            }
        }
    }
    else
        ok = d.bosses;
    if (!ok.empty())
        return ok[random2(ok.size())];
    level_id deeper = dce_gen_place(here);
    deeper.depth = min(deeper.depth + (floor == 1 ? 1 : 3), 15);
    for (int t = 0; t < 30; ++t)
    {
        dce_raw_place_guard raw;
        const monster_type bt = pick_monster(deeper, mons_class_is_stationary);
        if (bt != MONS_NO_MONSTER && !mons_is_unique(bt))
            return bt;
    }
    return MONS_NO_MONSTER;
}

static monster *_place_boss(monster_type mt, int rank, bool roaming,
                            const string &title, const string &district,
                            bool by_descent)
{
    const coord_def spot = _territory_spot(by_descent);
    mgen_data mg(mt);
    if (!spot.origin())
    {
        mg.pos = spot;
        mg.proximity = PROX_ANYWHERE;
    }
    else
        mg.proximity = PROX_AWAY_FROM_STAIRS;
    mg.behaviour = roaming ? BEH_WANDER : BEH_SLEEP;
    mg.flags |= MG_PERMIT_BANDS;
    mg.map_mask |= MMT_NO_MONS;
    monster *boss = place_monster(mg);
    if (!boss)
    {
        mg.pos.reset();
        mg.proximity = PROX_AWAY_FROM_STAIRS;
        boss = place_monster(mg);
    }
    if (!boss)
        return nullptr;

    const int floor = max(1, dce_floor_here());
    const encounter_def *enc = _encounter(district);
    if (!mons_is_unique(mt))
        boss->mname = _boss_name();
    boss->props[MON_BOSS_RANK] = rank;
    boss->props["dce_boss_title"] = title;
    boss->props["dce_enc"] = enc ? (int)enc->type : (int)ENC_LEADER;
    boss->props[MON_DISTRICT] = dce_district_name(level_id::current());
    // Rank, not raw health, is what makes a boss: experience and gear.
    if (rank > RANK_NEIGHBORHOOD || floor > 1 && !mons_is_unique(mt))
        boss->set_hit_dice(boss->get_hit_dice() + rank - 1 + (floor - 1) / 2);
    if (!mons_is_unique(mt))
    {
        boss->max_hit_points = boss->max_hit_points * (125 + 25 * rank) / 100;
        boss->hit_points = boss->max_hit_points;
    }
    boss->flags |= MF_FIGHTER;
    give_item(boss, env.absdepth0 + 3 * rank, false);
    // Territorial: it keeps to its ground (the stairwell, for a borough boss).
    boss->patrol_point = boss->pos();
    if (!roaming)
        boss->travel_target = MTRAV_PATROL;

    // What it keeps around it.
    const int mid = boss->mid;
    const beh_type beh = roaming ? BEH_WANDER : BEH_SLEEP;
    const int tier = _tier(level_id::current());
    const district_def *d = _district_for(level_id::current());
    if (enc && !enc->retinue.empty())
    {
        switch (enc->type)
        {
        case ENC_FUNGAL:
            // A ring of organisms: harmless toadstools on Floor 1, spore
            // launchers and acid spitters deeper.
            for (int i = 0; i < 4 + rank; ++i)
            {
                const monster_type o = floor == 1
                    ? (i % 3 ? MONS_TOADSTOOL : MONS_TOADSTOOL)
                    : enc->retinue[random2(enc->retinue.size())];
                _place_near(o, boss->pos(), 4, BEH_SLEEP, mid);
            }
            for (radius_iterator ri(boss->pos(), 4, C_SQUARE); ri; ++ri)
                if (_open_floor(*ri) && coinflip())
                    env.pgrid(*ri) |= FPROP_GLOW_MOLD;
            break;
        case ENC_MECH:
            for (int i = 0; i < 2 + rank; ++i)
                _place_near(MONS_SENTRY_TURRET, boss->pos(), 5, BEH_SLEEP, mid);
            for (int i = 0; i < rank; ++i)
                _place_near(MONS_SCRAP_DRONE, boss->pos(), 3, beh, mid);
            break;
        case ENC_UNDEAD:
            _scatter_feature(DNGN_GRANITE_STATUE, 2, true);
            for (radius_iterator ri(boss->pos(), 5, C_SQUARE); ri; ++ri)
                if (_open_floor(*ri) && one_chance_in(4))
                    env.pgrid(*ri) |= FPROP_OLD_BLOOD;
            for (int i = 0; i < 1 + (floor > 1 ? rank : tier); ++i)
                _place_near(enc->retinue[random2(enc->retinue.size())],
                            boss->pos(), 3, beh, mid);
            break;
        case ENC_HIVE:
            for (int i = 0; i < 2 + rank; ++i)
                _place_near(enc->retinue[0], boss->pos(), 3, beh, mid);
            break;
        case ENC_LEADER:
        case ENC_PACK:
        {
            // Its own band came with it; make up the rest from the district.
            int have = 0;
            for (monster_near_iterator mi(boss->pos(), LOS_NO_TRANS); mi; ++mi)
                if (*mi != boss && !mi->props.exists("dce_retinue"))
                    mi->props["dce_retinue"] = mid, ++have;
            const int want = floor == 1 ? 1 + tier : 2 + rank;
            for (int i = have; i < want; ++i)
            {
                monster_type f = enc->retinue[random2(enc->retinue.size())];
                if (floor == 1 && d && !_intro_ok(f, 2 + tier, tier))
                    f = _pick_from(*d, level_id::current(), RANDOM_MOBILE_MONSTER);
                _place_near(f, boss->pos(), 3, beh, mid);
            }
            break;
        }
        }
    }
    return boss;
}

static string _major_key(int rank)
{
    return make_stringf("%d:%s", dce_world_map(level_id::current()),
                        dce_boss_rank_name(rank));
}

#define MAJOR_DEAD_KEY "dce_major_dead"
#define BOSS_MAP_KEY   "dce_boss_map"   // hash floor -> true: map revealed

static bool _major_dead(int rank)
{
    return you.props.exists(MAJOR_DEAD_KEY)
           && you.props[MAJOR_DEAD_KEY].get_table().exists(_major_key(rank));
}

void dce_district_populate()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return;
    const int floor = dce_floor_of(here);
    const int flags = _flags(here);
    const string dkey = _district_key(here);
    // From Floor 2 local bosses roam their ground.
    const bool roaming = floor >= 2;

    // The neighborhood boss holds one map of its district, unless the
    // district has already been cleared.
    if ((flags & WMAP_BOSS) && !dce_district_key_cleared(dkey))
    {
        const monster_type bt = _choose_boss(*d, here);
        if (bt != MONS_NO_MONSTER)
        {
            if (monster *boss = _place_boss(bt, RANK_NEIGHBORHOOD, roaming,
                                            d->boss_title, d->id, false))
            {
                env.properties[LVL_BOSS_MID] = (int)boss->mid;
                you.props[BOSSES_KEY].get_table()[dkey]
                    = boss->full_name(DESC_PLAIN);
            }
        }
    }
    if (dce_district_key_cleared(dkey))
        env.properties[LVL_CLEARED] = true;

    // Higher ranks hold more: the borough boss sits on one of the floor's
    // stairwells; the city boss rules its district and carries the floor's
    // boss map; the province boss holds the way on from the bottom floor.
    if ((flags & WMAP_BOROUGH) && !_major_dead(RANK_BOROUGH))
    {
        static const monster_type borough[] =
            { MONS_OGRE, MONS_ORC_KNIGHT, MONS_BLACK_BEAR, MONS_MUTANT_HULK };
        if (monster *b = _place_boss(RANDOM_ELEMENT(borough), RANK_BOROUGH,
                                     false, "Borough Boss", d->id, true))
        {
            b->props["dce_guards_descent"] = true;
        }
    }
    if ((flags & WMAP_CITY) && !_major_dead(RANK_CITY))
    {
        static const monster_type city[] =
            { MONS_TWO_HEADED_OGRE, MONS_ORC_HIGH_PRIEST, MONS_ETTIN };
        _place_boss(floor >= 4 ? RANDOM_ELEMENT(city) : MONS_TWO_HEADED_OGRE,
                    RANK_CITY, false, "City Boss", d->id, false);
    }
    if ((flags & WMAP_PROVINCE) && !_major_dead(RANK_PROVINCE))
        _place_boss(MONS_DEEP_TROLL, RANK_PROVINCE, false, "Province Boss",
                    d->id, true);

    // Companion candidates: calm strays living in the district.
    for (int i = 0, n = d->strays.empty() ? 0 : 1 + random2(2); i < n; ++i)
    {
        mgen_data mg(d->strays[random2(d->strays.size())]);
        mg.behaviour = BEH_WANDER;
        mg.proximity = PROX_AWAY_FROM_STAIRS;
        mg.map_mask |= MMT_NO_MONS;
        if (monster *m = place_monster(mg))
        {
            m->attitude = ATT_GOOD_NEUTRAL;
            m->props["dce_stray"] = true;
            mons_att_changed(m);
        }
    }

    // Side locations hold more of the district's supplies.
    if (flags & WMAP_OPTIONAL)
        for (const auto &r : d->resources)
            if (r.first == OBJ_GOLD)
                _scatter_item(OBJ_GOLD, 0, 2);

    // Remember the starting population for replenishment.
    int pop = 0;
    for (monster_iterator mi; mi; ++mi)
        if (!mi->wont_attack() && !mi->is_firewood())
            ++pop;
    env.properties[LVL_POP] = pop;
}

void dce_boss_noticed(monster &mons)
{
    if (mons.props.exists(MON_SEEN_KEY))
        return;
    mons.props[MON_SEEN_KEY] = true;
    const int rank = dce_boss_rank(mons);
    mprf(MSGCH_WARN, "%s, %s (%s), is here.",
         mons.full_name(DESC_PLAIN).c_str(),
         mons.props["dce_boss_title"].get_string().c_str(),
         dce_boss_rank_name(rank));
    dsys_award("boss_seen", rank >= RANK_BOROUGH ? "big" : "");
    switch (mons.props["dce_enc"].get_int())
    {
    case ENC_FUNGAL:
        dce_guide_topic("boss_fungal");
        break;
    case ENC_MECH:
        dce_guide_topic("boss_mech");
        break;
    case ENC_UNDEAD:
        dce_guide_topic("boss_undead");
        break;
    default:
        break;
    }
    if (rank == RANK_NEIGHBORHOOD && !dce_district_cleared(level_id::current()))
    {
        dsys_say("Bring it down and this district stops getting new "
                 "residents. The current ones will stay, of course.");
    }
    if (mons.props.exists("dce_guards_descent"))
        dsys_say("That one sits on a stairwell down. There are others.");
}

static bool _is_retinue_of(const monster &m, const monster &boss)
{
    return m.props.exists("dce_retinue")
           && m.props["dce_retinue"].get_int() == (int)boss.mid;
}

// What a living, awake boss does with its surroundings: called every turn.
static void _encounter_turn(monster &boss)
{
    if (boss.asleep() || boss.foe != MHITNOT && !boss.get_foe())
        return;
    const bool engaged = you.can_see(boss) && boss.foe == MHITYOU;
    const int type = boss.props["dce_enc"].get_int();
    const int now = you.num_turns;
    const int next = boss.props.exists("dce_enc_next")
                     ? boss.props["dce_enc_next"].get_int() : 0;

    switch (type)
    {
    case ENC_FUNGAL:
    {
        // Fed by its living organisms: kill them and it stops mending.
        int fed = 0;
        for (monster_near_iterator mi(boss.pos(), LOS_NO_TRANS); mi; ++mi)
            if (_is_retinue_of(**mi, boss) && mi->alive())
                ++fed;
        if (fed && boss.hit_points < boss.max_hit_points)
        {
            boss.heal(fed);
            if (one_chance_in(8) && you.can_see(boss))
            {
                mprf("Pale threads pulse between %s and the fungus around it.",
                     boss.name(DESC_THE).c_str());
            }
        }
        // Spores burst around it while it fights.
        if (engaged && now >= next)
        {
            boss.props["dce_enc_next"] = now + 6;
            int puffs = 0;
            for (adjacent_iterator ai(boss.pos()); ai; ++ai)
                if (!cell_is_solid(*ai) && !cloud_at(*ai) && coinflip())
                    place_cloud(CLOUD_POISON, *ai, 3 + random2(3), &boss), ++puffs;
            if (puffs && you.can_see(boss))
                mprf("%s releases a cloud of spores.", boss.name(DESC_THE).c_str());
        }
        break;
    }
    case ENC_MECH:
    {
        // Its turrets power its plating.
        int turrets = 0;
        for (monster_iterator mi; mi; ++mi)
            if (_is_retinue_of(**mi, boss) && mi->type == MONS_SENTRY_TURRET)
                ++turrets;
        const bool shielded = turrets > 0;
        if (shielded != boss.props.exists("dce_shielded"))
        {
            if (shielded)
                boss.props["dce_shielded"] = true;
            else
            {
                boss.props.erase("dce_shielded");
                if (you.can_see(boss))
                    mprf("%s's plating flickers and goes dark.",
                         boss.name(DESC_THE).c_str());
            }
        }
        // Standing water shorts it out.
        if (feat_is_water(env.grid(boss.pos())) && !boss.has_ench(ENCH_PARALYSIS)
            && now >= next)
        {
            boss.props["dce_enc_next"] = now + 10;
            boss.add_ench(mon_enchant(ENCH_PARALYSIS, nullptr, 20));
            if (you.can_see(boss))
                mprf("%s shorts out in the water!", boss.name(DESC_THE).c_str());
        }
        break;
    }
    case ENC_UNDEAD:
        // Raises the dead lying in sight.
        if (engaged && now >= next)
        {
            for (radius_iterator ri(boss.pos(), LOS_NO_TRANS, true); ri; ++ri)
            {
                for (stack_iterator si(*ri); si; ++si)
                {
                    if (si->base_type != OBJ_CORPSES || actor_at(*ri)
                        || !mons_class_can_be_zombified(si->mon_type))
                    {
                        continue;
                    }
                    mgen_data mg(MONS_ZOMBIE);
                    mg.base_type = si->mon_type;
                    mg.pos = *ri;
                    mg.proximity = PROX_ANYWHERE;
                    mg.behaviour = BEH_HOSTILE;
                    mg.flags |= MG_FORCE_PLACE;
                    const string what = si->name(DESC_THE);
                    if (monster *z = place_monster(mg, true))
                    {
                        z->props["dce_retinue"] = (int)boss.mid;
                        destroy_item(si->index());
                        if (you.can_see(*z))
                            mprf("%s gestures; %s lurches upright.",
                                 boss.name(DESC_THE).c_str(), what.c_str());
                        boss.props["dce_enc_next"] = now + 8;
                        return;
                    }
                }
            }
            boss.props["dce_enc_next"] = now + 3;
        }
        break;
    case ENC_HIVE:
        // Workers emerge from the combs while the queen lives.
        if (engaged && now >= next)
        {
            boss.props["dce_enc_next"] = now + 12;
            int workers = 0;
            for (monster_iterator mi; mi; ++mi)
                if (_is_retinue_of(**mi, boss))
                    ++workers;
            if (workers < 6
                && _place_near(MONS_KILLER_BEE, boss.pos(), 2, BEH_HOSTILE,
                               boss.mid)
                && you.can_see(boss))
            {
                mpr("A worker crawls out of the comb.");
            }
        }
        break;
    case ENC_LEADER:
    case ENC_PACK:
        // A rallying cry or a howl: the band comes, from across the map.
        if (engaged && now >= next)
        {
            boss.props["dce_enc_next"] = now + (type == ENC_LEADER ? 10 : 15);
            int came = 0;
            for (monster_iterator mi; mi; ++mi)
            {
                if (*mi == &boss || mi->wont_attack() || mi->neutral()
                    || mi->is_firewood()
                    || !_is_retinue_of(**mi, boss)
                       && grid_distance(mi->pos(), boss.pos()) > 20)
                {
                    continue;
                }
                if (mi->asleep())
                    mi->behaviour = BEH_SEEK;
                mi->foe = MHITYOU;
                mi->target = you.pos();
                if (type == ENC_LEADER && you.can_see(**mi)
                    && grid_distance(mi->pos(), boss.pos()) <= 6
                    && !mi->has_ench(ENCH_MIGHT))
                {
                    mi->add_ench(mon_enchant(ENCH_MIGHT, &boss, 60));
                }
                ++came;
            }
            if (came && you.can_see(boss))
            {
                // The call fits the body: a howl needs a throat.
                const shout_type sh = mons_shouts(boss.type);
                const char *call =
                    type == ENC_LEADER ? "%s bellows orders: the band rallies!"
                    : (mons_habitat(boss) & HT_DEEP_WATER)
                      && !(mons_habitat(boss) & HT_DRY_LAND)
                        ? "%s churns the water, and everything in it comes looking."
                    : sh == S_HOWL || sh == S_BARK || sh == S_GROWL
                        ? "%s lets out a long howl, and the pack answers."
                    : sh == S_SILENT
                        ? "%s stirs, and what serves it closes in."
                        : "%s calls out, and its followers answer.";
                mprf(MSGCH_WARN, call, boss.name(DESC_THE).c_str());
            }
        }
        break;
    }
}

/// A mechanical boss's plating holds while its turrets stand; lightning
/// stuns it. Returns the damage to apply.
int dce_boss_adjust_damage(monster &mons, int amount, beam_type flavour)
{
    if (!dce_boss_rank(mons) || mons.props["dce_enc"].get_int() != ENC_MECH)
        return amount;
    if (flavour == BEAM_ELECTRICITY && !mons.has_ench(ENCH_PARALYSIS))
    {
        mons.add_ench(mon_enchant(ENCH_PARALYSIS, nullptr, 20));
        if (you.can_see(mons))
            mprf("%s seizes up, sparking.", mons.name(DESC_THE).c_str());
        return amount * 3 / 2;
    }
    if (mons.props.exists("dce_shielded"))
        return amount / 2;
    return amount;
}

void dce_boss_died(monster &mons)
{
    const int rank = dce_boss_rank(mons);
    if (rank == RANK_NONE)
        return;
    const level_id here = level_id::current();

    // Every boss leaves something worth taking.
    const int floor = max(1, dce_floor_here());
    const int gold = (20 + random2(20)) * floor * rank * (floor >= 2 ? 2 : 1);
    item_def g;
    g.base_type = OBJ_GOLD;
    g.quantity = gold;
    g.rnd = 1 + random2(255); // appearance seed; saves reject 0
    copy_item_to_grid(g, mons.pos());

    // What it kept around it falls apart.
    const int type = mons.props["dce_enc"].get_int();
    int broke = 0;
    for (monster_iterator mi; mi; ++mi)
    {
        if (*mi == &mons || !_is_retinue_of(**mi, mons))
            continue;
        switch (type)
        {
        case ENC_FUNGAL:
        case ENC_MECH:
            // Organisms wither, turrets shut down.
            if (mons_class_is_stationary(mi->type))
            {
                monster_die(**mi, KILL_RESET, NON_MONSTER, true);
                ++broke;
            }
            break;
        case ENC_UNDEAD:
            if (mi->type == MONS_ZOMBIE)
            {
                monster_die(**mi, KILL_RESET, NON_MONSTER, true);
                ++broke;
            }
            break;
        default:
            // The band loses heart: some flee, a beaten animal may calm.
            if (type == ENC_PACK && dce_companion_candidate(**mi)
                && one_chance_in(3))
            {
                mi->attitude = ATT_GOOD_NEUTRAL;
                mi->props["dce_stray"] = true;
                mons_att_changed(*mi);
            }
            else
                mi->add_ench(mon_enchant(ENCH_FEAR, &you, 100 + random2(100)));
            ++broke;
            break;
        }
    }
    if (broke)
    {
        mprf(MSGCH_GOD, "<cyan>%s</cyan>",
             type == ENC_FUNGAL ? "The fungus around it withers."
             : type == ENC_MECH ? "Its turrets power down."
             : type == ENC_UNDEAD ? "Its dead fall still."
             : "Its followers lose heart.");
    }

    if (rank == RANK_NEIGHBORHOOD && env.properties.exists(LVL_BOSS_MID)
        && env.properties[LVL_BOSS_MID].get_int() == (int)mons.mid)
    {
        env.properties[LVL_CLEARED] = true;
        you.props[CLEARED_KEY].get_table()[_district_key(here)] = you.num_turns;
        mprf(MSGCH_GOD, "<cyan>%s is cleared: no more residents will arrive.</cyan>",
             dce_district_name(here).c_str());
    }
    if (rank > RANK_NEIGHBORHOOD)
        you.props[MAJOR_DEAD_KEY].get_table()[_major_key(rank)] = you.num_turns;
    if (rank == RANK_CITY)
    {
        you.props[BOSS_MAP_KEY].get_table()[make_stringf("%d", floor)] = true;
        mprf(MSGCH_GOD, "<cyan>The city boss carried a map of this floor, "
             "marked with every major boss's ground.</cyan>");
        for (const auto &l : dce_boss_map_lines(floor))
            mprf("  %s: %s", l.first.c_str(), l.second.c_str());
    }
}

/// The floor's major boss territories, once a city boss's map is taken.
vector<pair<string, string>> dce_boss_map_lines(int floor)
{
    vector<pair<string, string>> out;
    if (!you.props.exists(BOSS_MAP_KEY)
        || !you.props[BOSS_MAP_KEY].get_table().exists(make_stringf("%d", floor)))
    {
        return out;
    }
    for (int m = 0; m < dce_world_map_count(); ++m)
    {
        if (dce_map_floor(m) != floor)
            continue;
        const int f = dce_map_flags(m);
        const string where = dce_district_display_name(dce_map_district(m));
        auto add = [&](int rank, const char *what)
        {
            const bool dead = you.props.exists(MAJOR_DEAD_KEY)
                && you.props[MAJOR_DEAD_KEY].get_table().exists(
                       make_stringf("%d:%s", m, dce_boss_rank_name(rank)));
            out.emplace_back(what, where + (dead ? " (defeated)" : ""));
        };
        if (f & WMAP_BOROUGH)
            add(RANK_BOROUGH, "Borough boss, on a stairwell");
        if (f & WMAP_CITY)
            add(RANK_CITY, "City boss");
        if (f & WMAP_PROVINCE)
            add(RANK_PROVINCE, "Province boss");
        if (f & WMAP_BOSS)
        {
            const string key = dce_map_district_key(m);
            out.emplace_back("Neighborhood boss", where
                             + (dce_district_key_cleared(key) ? " (defeated)" : ""));
        }
    }
    return out;
}

bool dce_district_key_cleared(const string &key)
{
    return you.props.exists(CLEARED_KEY)
           && you.props[CLEARED_KEY].get_table().exists(key);
}

bool dce_district_cleared(const level_id &lid)
{
    return dce_district_key_cleared(_district_key(lid));
}

// ---------------------------------------------------------------------------
// Replenishment, arrival, boss encounters
// ---------------------------------------------------------------------------

static void _replenish()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d || env.properties.exists(LVL_CLEARED) || dce_district_cleared(here))
        return;
    const int initial = env.properties.exists(LVL_POP)
                        ? env.properties[LVL_POP].get_int() : 10;
    int now = 0;
    for (monster_iterator mi; mi; ++mi)
        if (!mi->wont_attack() && !mi->is_firewood())
            ++now;
    if (now >= initial * 4 / 5)
        return;
    // About one arrival every 150 turns while below strength.
    if (!one_chance_in(150))
        return;

    mgen_data mg(WANDERING_MONSTER);
    if (!d->pop.empty())
        mg.cls = _pick_from(*d, here, RANDOM_MOBILE_MONSTER);
    mg.proximity = PROX_AWAY_FROM_PLAYER;
    mg.flags |= MG_PERMIT_BANDS;
    mons_place(mg);
}

// ---------------------------------------------------------------------------
// Early knowledge. Across the first two maps a crawler visits, one basic
// tome or one ordinary recipe lies on the way in, half the time each; a
// low-cost spell scroll lies on the second map's way in. If the early find
// was a recipe, the third map's way in holds a basic tome instead, so magic
// stays discoverable early in every run without being handed over.
// ---------------------------------------------------------------------------
#define EARLY_KEY  "dce_early_knowledge"   // you.props: "tome"/"recipe"
#define EARLY_SCROLL_KEY "dce_early_scroll"
#define EARLY_TOME_KEY   "dce_early_tome"

/// A spot the crawler can walk to from where they stand without passing a
/// hostile creature: on the way in, not in a safe room.
static coord_def _way_in_spot(int lo, int hi, int keep_off = 3,
                               int *steps = nullptr)
{
    map<coord_def, int> dist;
    vector<coord_def> queue = { you.pos() };
    dist[you.pos()] = 0;
    auto near_hostile = [keep_off](const coord_def &c) {
        for (radius_iterator ri(c, keep_off, C_SQUARE); ri; ++ri)
            if (const monster *m = monster_at(*ri))
                if (m->attitude == ATT_HOSTILE && !m->is_firewood())
                    return true;
        return false;
    };
    for (size_t i = 0; i < queue.size(); ++i)
    {
        const coord_def c = queue[i];
        const int d = dist[c];
        if (d >= hi)
            continue;
        for (adjacent_iterator ai(c); ai; ++ai)
        {
            const coord_def n = *ai;
            if (dist.count(n) || !in_bounds(n))
                continue;
            const dungeon_feature_type f = env.grid(n);
            if (!(feat_has_solid_floor(f) || feat_is_door(f))
                || feat_is_water(f) || feat_is_trap(f) || near_hostile(n))
            {
                continue;
            }
            dist[n] = d + 1;
            queue.push_back(n);
        }
    }
    vector<coord_def> spots;
    for (const auto &p : dist)
        if (p.second >= lo && p.second <= hi && _open_floor(p.first)
            && !dce_safe_room_at(p.first) && !actor_at(p.first)
            && !dce_descent_at(p.first))
        {
            spots.push_back(p.first);
        }
    if (spots.empty() && lo > 1)
        return _way_in_spot(1, hi, keep_off, steps);
    // A creature waiting by the way in: still place the find, beside the
    // crawler's own path rather than nowhere.
    if (spots.empty() && keep_off > 1)
        return _way_in_spot(lo, hi, 1, steps);
    if (spots.empty())
        return coord_def();
    // A find is only an opportunity if it can be noticed: prefer cells in
    // sight from where the crawler arrived (still 'lo' steps or more along
    // the way in); otherwise anywhere in the ring.
    vector<coord_def> seen;
    for (const coord_def &p : spots)
        if (you.see_cell(p))
            seen.push_back(p);
    if (!seen.empty())
        spots.swap(seen);
    const coord_def c = spots[random2(spots.size())];
    if (steps)
        *steps = dist[c];
    return c;
}

/// An ordinary recipe that suits the district, one the crawler lacks.
static string _local_recipe(const string &district)
{
    vector<const char *> ids;
    if (district == "grotto")
        ids = { "antidote", "healing_draught" };
    else if (district == "burrows")
        ids = { "treats", "healing_draught" };
    else if (district == "warrens")
        ids = { "whetstone", "treats" };
    else if (district == "scrapyard")
        ids = { "spike_trap", "whetstone" };
    else if (district == "boneyard")
        ids = { "whetstone", "armour_patch" };
    else if (district == "drains")
        ids = { "armour_patch", "antidote" };
    ids.insert(ids.end(), { "healing_draught", "antidote", "treats",
                            "whetstone", "armour_patch", "spike_trap" });
    for (const char *id : ids)
        if (!dce_knows_recipe(id))
            return id;
    return "";
}

static bool _drop_on_way_in(const item_def &it, const char *what)
{
    int steps = 0;
    const coord_def c = _way_in_spot(6, 40, 3, &steps);
    if (!in_bounds(c))
        return false;
    copy_item_to_grid(it, c);
    // For discoverability checks: how far along the way in, and whether it
    // is in sight from where the crawler arrived.
    env.properties["dce_early_drop"].get_vector().push_back(make_stringf(
        "%s:%d:%d", what, steps, you.see_cell(c) ? 1 : 0));
    dprf("dce early knowledge: %s (%s) at %d,%d", what,
         it.name(DESC_PLAIN).c_str(), c.x, c.y);
    return true;
}

static void _early_knowledge(int nth, const string &district)
{
    if (nth > 3)
        return;
    if (!you.props.exists(EARLY_KEY) && (nth == 2 || coinflip()))
    {
        const string recipe = _local_recipe(district);
        const bool tome = recipe.empty() || coinflip();
        if (tome ? _drop_on_way_in(dce_make_tome(dce_pick_basic_spell()), "tome")
                 : _drop_on_way_in(dce_make_recipe_notes(recipe), "recipe"))
        {
            you.props[EARLY_KEY] = tome ? "tome" : "recipe";
            if (tome)
                you.props[EARLY_TOME_KEY] = true;
        }
    }
    if (nth >= 2 && !you.props.exists(EARLY_SCROLL_KEY)
        && _drop_on_way_in(dce_make_spell_scroll(dce_pick_basic_spell(), 1),
                           "scroll"))
    {
        you.props[EARLY_SCROLL_KEY] = true;
    }
    if (nth == 3 && !you.props.exists(EARLY_TOME_KEY)
        && _drop_on_way_in(dce_make_tome(dce_pick_basic_spell()), "tome"))
    {
        you.props[EARLY_TOME_KEY] = true;
    }
}

void dce_district_arrived()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return;
    dce_world_arrived();
    CrawlHashTable &visited = you.props[VISITED_KEY].get_table();
    const string key = here.describe();
    if (visited.exists(key))
        return;
    visited[key] = you.num_turns;

    const int floor = dce_floor_of(here);
    const int flags = _flags(here);
    const string dkey = _district_key(here);
    const bool new_district = !visited.exists("district:" + dkey);
    visited["district:" + dkey] = you.num_turns;
    if (flags & WMAP_OPTIONAL)
        mprf(MSGCH_GOD, "<cyan>Floor %d: a side area of %s.</cyan>", floor,
             dce_district_display_name(d->id).c_str());
    else
        mprf(MSGCH_GOD, "<cyan>Floor %d: %s.</cyan>", floor,
             dce_district_display_name(d->id).c_str());
    if (new_district)
    {
        mpr(d->arrival);
        dsys_award("district", d->name);
    }
    if (flags & WMAP_BOSS && !dce_district_key_cleared(dkey))
        mprf(MSGCH_GOD, "<cyan>This is the neighborhood boss's own ground.</cyan>");
    if (flags & WMAP_GUILD)
        mpr("Somewhere here is the guild hall, where crawlers register.");

    if (floor == 1)
    {
        int nth = 0;
        for (const auto &v : visited)
            if (!starts_with(v.first, "district:"))
                ++nth;
        _early_knowledge(nth, d->id);
    }
}

void dce_district_turn()
{
    if (!dce_in_district())
        return;
    _replenish();
    dce_world_note_seen();
    dce_creature_turn();

    // Boss encounters, and the first sighting of a descent stairwell.
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (dce_boss_rank(**mi) && you.can_see(**mi))
            dce_boss_noticed(**mi);
    for (monster_iterator mi; mi; ++mi)
        if (dce_boss_rank(**mi) && mi->props.exists("dce_enc"))
            _encounter_turn(**mi);

    const level_id here = level_id::current();
    if (!env.properties.exists("dce_descent_seen"))
    {
        for (radius_iterator ri(you.pos(), LOS_NO_TRANS); ri; ++ri)
        {
            if (dce_descent_at(*ri) && you.see_cell(*ri))
            {
                env.properties["dce_descent_seen"] = true;
                mprf(MSGCH_GOD, "<cyan>You have found a stairwell down to "
                     "Floor %d.</cyan>", dce_floor_of(here) + 1);
                dsys_award("descent", make_stringf("Floor %d",
                                                   dce_floor_of(here)));
                break;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Scavengers
// ---------------------------------------------------------------------------

bool dce_is_scavenger(const monster &mons)
{
    switch (mons.type)
    {
    case MONS_RAT:
    case MONS_RIVER_RAT:
    case MONS_JACKAL:
    case MONS_HOUND:
    case MONS_NECROPHAGE:
    case MONS_DART_SLUG:
    case MONS_BOMBARDIER_BEETLE:
    case MONS_HOG:
    case MONS_GNOLL_BOUDA:
        return true;
    default:
        return false;
    }
}

bool dce_scavenger_act(monster &mons)
{
    if (!dce_is_scavenger(mons) || mons.friendly() || mons.asleep()
        || mons.confused() || mons.caught())
    {
        return false;
    }
    // Busy fighting something it can see: no time for carrion.
    if (mons.foe != MHITNOT && mons.get_foe()
        && mons.can_see(*mons.get_foe()) && !mons.neutral())
    {
        return false;
    }

    // Eat what's underfoot.
    for (stack_iterator si(mons.pos()); si; ++si)
    {
        if (si->base_type != OBJ_CORPSES)
            continue;
        if (you.can_see(mons))
        {
            mprf("%s devours %s.", mons.name(DESC_THE).c_str(),
                 si->name(DESC_THE).c_str());
        }
        mons.heal(5 + mons.get_hit_dice() * 2);
        destroy_item(si->index());
        mons.speed_increment -= 10;
        return true;
    }

    // Head for the nearest abandoned corpse it can see.
    coord_def best;
    int best_d = 99;
    for (radius_iterator ri(mons.pos(), 7, C_SQUARE, LOS_NO_TRANS, true); ri; ++ri)
    {
        const int idx = env.igrid(*ri);
        if (idx == NON_ITEM)
            continue;
        bool corpse = false;
        for (stack_iterator si(*ri); si; ++si)
            if (si->base_type == OBJ_CORPSES)
                corpse = true;
        if (!corpse || actor_at(*ri) && *ri != mons.pos())
            continue;
        const int dist = grid_distance(mons.pos(), *ri);
        if (dist < best_d)
            best_d = dist, best = *ri;
    }
    if (best_d < 99)
    {
        mons.target = best;
        if (mons.behaviour == BEH_SEEK && mons.foe == MHITNOT)
            mons.behaviour = BEH_WANDER;
    }
    return false;
}

// ---------------------------------------------------------------------------
// Summary for the hero panel
// ---------------------------------------------------------------------------

vector<pair<string, string>> dce_district_summary()
{
    vector<pair<string, string>> out;
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return out;
    const string dkey = _district_key(here);
    out.emplace_back(dce_place_label(false), d->arrival);
    string boss = "unknown";
    if (you.props.exists(BOSSES_KEY)
        && you.props[BOSSES_KEY].get_table().exists(dkey))
    {
        boss = you.props[BOSSES_KEY].get_table()[dkey].get_string();
    }
    out.emplace_back("Neighborhood boss",
                     boss + (dce_district_cleared(here)
                             ? " - defeated; no new arrivals"
                             : " - alive; residents keep arriving"));
    for (const auto &l : dce_world_here_lines())
        out.push_back(l);
    // Districts of this floor the crawler has been through.
    const int floor = dce_floor_of(here);
    vector<string> seen;
    const CrawlHashTable *visited = you.props.exists(VISITED_KEY)
        ? &you.props[VISITED_KEY].get_table() : nullptr;
    for (int m = 0; m < dce_world_map_count(); ++m)
    {
        const string k = dce_map_district_key(m);
        if (dce_map_floor(m) != floor || find(seen.begin(), seen.end(), k) != seen.end())
            continue;
        seen.push_back(k);
        if (!visited || !visited->exists("district:" + k))
            continue;
        out.emplace_back("Visited", dce_district_display_name(dce_map_district(m))
                         + (dce_district_key_cleared(k) ? " (cleared)" : ""));
    }
    for (const auto &l : dce_boss_map_lines(floor))
        out.push_back(l);
    return out;
}

// ---------------------------------------------------------------------------
// What locals can tell a crawler (social information)
// ---------------------------------------------------------------------------

/// Where this district's neighborhood boss holds out, in a local's words.
string dce_district_boss_hint()
{
    const int here = dce_world_map(level_id::current());
    if (here < 0)
        return "";
    const string dkey = dce_map_district_key(here);
    if (dce_district_key_cleared(dkey))
        return "The boss round here's dead. Things'll get quieter.";
    string boss = "the boss";
    if (you.props.exists(BOSSES_KEY)
        && you.props[BOSSES_KEY].get_table().exists(dkey))
    {
        boss = you.props[BOSSES_KEY].get_table()[dkey].get_string();
    }
    for (int m = 0; m < dce_world_map_count(); ++m)
    {
        if (dce_map_district_key(m) != dkey || !(dce_map_flags(m) & WMAP_BOSS))
            continue;
        you.props["dce_boss_told"].get_table()[dkey] = true;
        if (m == here)
        {
            return make_stringf("%s runs this stretch. Holes up near the "
                                "middle, keeps the best stuff close.", boss.c_str());
        }
        return make_stringf("%s runs %s, but holes up deeper in. Not this "
                            "stretch: the next one over.", boss.c_str(),
                            dce_district_display_name(dce_map_district(m)).c_str());
    }
    return "";
}

/// A real lead: a settlement, captives or a raider camp on this floor.
string dce_quest_lead()
{
    const int here = dce_world_map(level_id::current());
    if (here < 0)
        return "";
    const int floor = dce_map_floor(here);
    for (int m = 0; m < dce_world_map_count(); ++m)
    {
        if (dce_map_floor(m) != floor || m == here)
            continue;
        const string d = dce_map_district(m);
        if (d == "raiders" && !dce_district_key_cleared(dce_map_district_key(m)))
        {
            return "Raiders took people. They keep them caged in their camp. "
                   "Somebody with a key, or a quick tongue, or good hands "
                   "with a lock could get them out.";
        }
        if (d == "settlement")
        {
            return "There's a settlement, crawlers like you. They trade, and "
                   "they pay for help when the raiders come calling.";
        }
        if (d == "scrapyard")
        {
            return "The scrapyard's full of dead machines and some live "
                   "ones. Locked labs, if you can get the doors working.";
        }
    }
    return "";
}

// ---------------------------------------------------------------------------
// Generated social encounters (Spec 02): a toll sentry on a real passage,
// a wounded tunnel beast
// ---------------------------------------------------------------------------

/// After the passages are placed (dce-world.cc): encounters that need them.
void dce_district_encounters()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d || !env.properties.exists("dce_links"))
        return;
    const string id = d->id;

    // A warren clan's sentry keeps one of the map's passages and asks a toll.
    monster_type sentry = id == "warrens" ? MONS_HOBGOBLIN
                        : id == "orchold" || id == "warcamp" ? MONS_ORC
                        : id == "hunt" ? MONS_GNOLL
                        : MONS_NO_MONSTER;
    if (sentry != MONS_NO_MONSTER)
    {
        const CrawlHashTable &links = env.properties["dce_links"].get_table();
        vector<coord_def> doors;
        for (const auto &e : links)
            if (e.first[0] == 'L')
            {
                const int code = e.second.get_int();
                doors.push_back(coord_def(code % GXM, code / GXM));
            }
        // Not the gate the System drops a newcomer beside: a toll post whose
        // three squares reach into the drop zone (seven round the shaft)
        // would give a crawler with empty pockets three turns' notice before
        // their first decision. Another passage keeps the post; with none,
        // the furthest one does.
        if (links.exists("S") && doors.size() > 1)
        {
            const int code = links["S"].get_int();
            const coord_def shaft(code % GXM, code / GXM);
            vector<coord_def> far;
            for (const coord_def &c : doors)
                if (grid_distance(c, shaft) > 10)
                    far.push_back(c);
            if (far.empty())
            {
                sort(doors.begin(), doors.end(),
                     [&](const coord_def &a, const coord_def &b)
                     { return grid_distance(a, shaft) > grid_distance(b, shaft); });
                doors.resize(1);
            }
            else
                doors = far;
        }
        if (!doors.empty())
        {
            const coord_def door = doors[random2(doors.size())];
            if (monster *m = _place_near(sentry, door, 2, BEH_SEEK, 0))
            {
                m->props["dce_guard_pos"] = door;
                m->props["dce_toll"] = 10;
                m->props["dce_role"] = "sentry";
                dce_social_profile(*m);
            }
        }
    }

    // A wounded animal hiding out: assess it, treat it, win it over.
    if ((id == "burrows" || id == "hunt" || id == "drains" || id == "grotto")
        && x_chance_in_y(2, 3))
    {
        const monster_type beast = id == "hunt" ? MONS_HOUND
                                 : id == "drains" ? MONS_RIVER_RAT
                                 : MONS_JACKAL;
        for (int tries = 0; tries < 50; ++tries)
        {
            const coord_def c = random_in_bounds();
            if (env.grid(c) != DNGN_FLOOR || actor_at(c) || dce_safe_room_at(c))
                continue;
            if (monster *m = _place_near(beast, c, 1, BEH_WANDER, 0))
            {
                m->hit_points = max(1, m->max_hit_points * 3 / 10);
                m->props["dce_wounded_beast"] = true;
                dce_social_profile(*m);
            }
            break;
        }
    }
}
