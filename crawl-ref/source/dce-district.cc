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

#include <algorithm>

#include "act-iter.h"
#include "attitude-change.h"
#include "branch.h"
#include "coordit.h"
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

#define PLAN_KEY        "dce_plan"          // vector of district ids, D:1..
#define BOSSES_KEY      "dce_boss_names"    // hash "D:n" -> boss name
#define CLEARED_KEY     "dce_cleared"       // hash "D:n" -> turn cleared
#define VISITED_KEY     "dce_visited"       // hash "D:n" -> turn first entered
#define LVL_BOSS_MID    "dce_boss_mid"
#define LVL_CLEARED     "dce_level_cleared"
#define LVL_POP         "dce_initial_pop"
#define LVL_LAST_SPAWN  "dce_last_spawn"
#define MON_BOSS_RANK   "dce_boss_rank"
#define MON_DISTRICT    "dce_district_born"
#define MON_SEEN_KEY    "dce_boss_seen"

static const int FLOOR_MAPS = 3;
static const int DISTRICT_FLOORS = 5;   // D:1-15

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
        { MONS_IGUANA, 6 }, { MONS_HOUND, 4 } },
      { MONS_HOUND, MONS_IGUANA, MONS_RIVER_RAT },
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
      { { MONS_DART_SLUG, 20 }, { MONS_BURSTSHROOM, 18 }, { MONS_SLEEPCAP, 14 },
        { MONS_ENDOPLASM, 12 }, { MONS_TOADSTOOL, 10 },
        { MONS_BALLISTOMYCETE, 8 }, { MONS_CAUSTIC_SPORANGIUM, 6 },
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
      { { OBJ_SCROLLS, SCR_SPELL }, { OBJ_POTIONS, POT_HEAL_WOUNDS } } },

    { "drains", "Flooded Drains",
      "Brick channels half full of black water. Something splashes out of sight.",
      1, 2,
      { { MONS_RIVER_RAT, 20 }, { MONS_RAT, 15 }, { MONS_BULLFROG, 15 },
        { MONS_IGUANA, 10 }, { MONS_ADDER, 8 }, { MONS_ELECTRIC_EEL, 8 },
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
      { { OBJ_GOLD, 0 }, { OBJ_SCROLLS, SCR_SPELL } } },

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
// The plan: which district each map of each floor is
// ---------------------------------------------------------------------------

static void _make_plan()
{
    CrawlVector &plan = you.props[PLAN_KEY].new_vector(SV_STR);
    for (int floor = 1; floor <= DISTRICT_FLOORS; ++floor)
    {
        vector<const district_def *> pool;
        for (const auto &d : districts)
            if (floor >= d.floor_min && floor <= d.floor_max)
                pool.push_back(&d);
        shuffle_array(pool);
        // Floor 3 always has a settlement, first: the floor of inhabitants.
        if (floor == 3)
        {
            for (size_t i = 0; i < pool.size(); ++i)
                if (string(pool[i]->id) == "settlement")
                    swap(pool[0], pool[i]);
        }
        // Avoid reusing a district picked on the floor above, if possible.
        for (int m = 0; m < FLOOR_MAPS; ++m)
        {
            const district_def *pick = pool[m % pool.size()];
            if (floor > 1 && m == 0 && pool.size() > FLOOR_MAPS)
            {
                const string prev = plan[plan.size() - 1].get_string();
                if (prev == pick->id)
                    swap(pool[0], pool[FLOOR_MAPS]), pick = pool[0];
            }
            plan.push_back(string(pick->id));
        }
    }
}

static const district_def *_district_for(const level_id &lid)
{
    if (!_district_game() || lid.branch != BRANCH_DUNGEON || lid.depth < 1
        || lid.depth > DISTRICT_FLOORS * FLOOR_MAPS)
    {
        return nullptr;
    }
    if (!you.props.exists(PLAN_KEY))
        _make_plan();
    const CrawlVector &plan = you.props[PLAN_KEY].get_vector();
    if (lid.depth > (int)plan.size())
        return nullptr;
    return _find_district(plan[lid.depth - 1].get_string());
}

int dce_floor_of(const level_id &lid)
{
    if (!_district_for(lid))
        return 0;
    return (lid.depth - 1) / FLOOR_MAPS + 1;
}

int dce_floor_here()
{
    return dce_floor_of(level_id::current());
}

static int _map_index(const level_id &lid)
{
    return (lid.depth - 1) % FLOOR_MAPS;
}

// Floor 1 is introductory: packs there are small (at most one follower on
// its first map, two on the second, three on the third).
int dce_band_cap()
{
    const level_id here = level_id::current();
    if (dce_floor_of(here) != 1)
        return 99;
    return 1 + _map_index(here);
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

/// How stairs read inside the districts: passages between the districts of
/// a floor, stairwells between floors. Empty for anything else.
string dce_stair_description(dungeon_feature_type feat)
{
    const level_id here = level_id::current();
    if (!dce_district_level(here))
        return "";
    const int floor = dce_floor_of(here);
    const int idx = _map_index(here);
    if (feat_is_stone_stair_down(feat))
    {
        if (idx == FLOOR_MAPS - 1)
            return make_stringf("stairwell down to Floor %d", floor + 1);
        level_id next = here;
        next.depth++;
        const string name = dce_district_name(next);
        return name.empty() ? "" : "passage on to " + name;
    }
    if (feat_is_stone_stair_up(feat))
    {
        if (idx == 0)
            return floor > 1 ? make_stringf("stairwell up to Floor %d", floor - 1)
                             : "";
        level_id prev = here;
        prev.depth--;
        const string name = dce_district_name(prev);
        return name.empty() ? "" : "passage back to " + name;
    }
    return "";
}

bool dce_is_floor_descent(const level_id &from, dungeon_feature_type feat)
{
    if (!dce_district_level(from) || !feat_is_stone_stair_down(feat))
        return false;
    return _map_index(from) == FLOOR_MAPS - 1;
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
    return dmg <= 4 + 2 * map;
}

static monster_type _pick_from(const district_def &d, const level_id &lid,
                               monster_type kind)
{
    // The first map of a floor is the gentlest: weaker half weighted up.
    const bool first = _map_index(lid) == 0;
    // Floor 1 is introductory: its maps hold creatures of HD 2/3/4 at most
    // that are ordinary Dungeon fare by then or plainly weak hitters (see
    // _intro_ok); the stronger members of a district live on deeper floors.
    const bool intro = dce_floor_of(lid) == 1;
    const int max_hd = 2 + _map_index(lid);
    int total = 0;
    vector<pair<monster_type, int>> w;
    for (int pass = 0; pass < 2 && !total; ++pass)
    for (size_t i = 0; i < d.pop.size(); ++i)
    {
        if (!_pickable(d.pop[i].first, kind))
            continue;
        if (!pass && intro
            && !_intro_ok(d.pop[i].first, max_hd, _map_index(lid)))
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
        else if (r.first == OBJ_SCROLLS && r.second == SCR_SPELL)
        {
            static const spell_type intro_spells[] =
            {
                SPELL_MAGIC_DART, SPELL_FOXFIRE, SPELL_STING, SPELL_BLINK,
                SPELL_FREEZE, SPELL_SHOCK, SPELL_SANDBLAST, SPELL_SLOW,
                SPELL_CONFUSING_TOUCH,
            };
            for (int t = 0; t < 40; ++t)
            {
                const coord_def c = random_in_bounds();
                if (!_open_floor(c))
                    continue;
                copy_item_to_grid(dce_make_spell_scroll(
                    RANDOM_ELEMENT(intro_spells), 1), c);
                break;
            }
        }
        else
            _scatter_item(r.first, r.second, 1);
    }

    // Floor 1 teaches: each district hides a potion for one useful skill.
    if (dce_floor_here() == 1)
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

    // Every district has at least one safe room; floor 1 is generous.
    // Floors 2+ add merchants inside them; floor 3's settlement adds the
    // guild where race and class are chosen.
    static const char *basic_rooms[] =
        { "dce_safe_room_den", "dce_safe_room_bunk", "dce_safe_room_cell" };
    static const char *market_rooms[] =
        { "dce_safe_room_market", "dce_safe_room_clinic" };

    // The first room always has a guide on duty (the cell has none).
    if (floor >= 2)
        _place_safe_room(RANDOM_ELEMENT(market_rooms));
    else
        _place_safe_room(basic_rooms[random2(2)]);
    if (floor == 1 || one_chance_in(2))
        _place_safe_room(RANDOM_ELEMENT(basic_rooms));
    if (string(d->id) == "settlement")
        _place_safe_room("dce_safe_room_guild");

    // Constituent locations. Their residents (mutants, hulks, raiders) are
    // beyond an introductory floor, so they start on Floor 2.
    for (const char *loc : d->locations)
        if (floor >= 2 && (string(d->id) == "settlement" || x_chance_in_y(2, 3)))
            _place_named(loc);

    // The System's challenge pylon: one district per floor offers it.
    if (_map_index(here) == (floor % FLOOR_MAPS) && floor <= 4)
        _place_named("dce_challenge_pit");
}

// ---------------------------------------------------------------------------
// Bosses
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

static monster *_place_boss(monster_type mt, int rank, bool roaming,
                            const string &title)
{
    mgen_data mg(mt);
    mg.proximity = PROX_AWAY_FROM_STAIRS;
    mg.behaviour = roaming ? BEH_WANDER : BEH_SLEEP;
    mg.flags |= MG_PERMIT_BANDS;
    mg.map_mask |= MMT_NO_MONS;
    monster *boss = place_monster(mg);
    if (!boss)
        return nullptr;

    const int floor = max(1, dce_floor_here());
    boss->mname = _boss_name();
    boss->props[MON_BOSS_RANK] = rank;
    boss->props["dce_boss_title"] = title;
    boss->props[MON_DISTRICT] = dce_district_name(level_id::current());
    boss->set_hit_dice(boss->get_hit_dice() + rank + floor - 1);
    // Floor 1 bosses are tougher locals, not walls: half again their health.
    const int mult = floor == 1 ? 150 : 150 + 50 * rank;
    boss->max_hit_points = max(boss->max_hit_points * mult / 100,
                               boss->max_hit_points + 10 * rank);
    boss->hit_points = boss->max_hit_points;
    boss->flags |= MF_FIGHTER;
    give_item(boss, env.absdepth0 + 3 * rank, false);

    // An escort from the district, if its kind has no band of its own.
    int escort = 0;
    for (monster_near_iterator mi(boss->pos(), LOS_NO_TRANS); mi; ++mi)
        if (*mi != boss && mi->type != MONS_NO_MONSTER)
            ++escort;
    const district_def *d = _district_for(level_id::current());
    // Floor 1 is introductory: its first boss stands alone, the next ones
    // bring one or two followers.
    const int want = floor == 1 ? _map_index(level_id::current()) : 2 + rank;
    for (int i = escort; d && i < want && !d->pop.empty(); ++i)
    {
        mgen_data emg(_pick_from(*d, level_id::current(), RANDOM_MOBILE_MONSTER));
        emg.pos = boss->pos();
        emg.proximity = PROX_ANYWHERE;
        emg.behaviour = mg.behaviour;
        emg.flags |= MG_FORCE_PLACE;
        // place near the boss
        for (distance_iterator di(boss->pos(), true, true, 3); di; ++di)
        {
            if (!monster_habitable_grid(emg.cls, *di) || actor_at(*di)
                || map_masked(*di, MMT_VAULT) && !map_masked(boss->pos(), MMT_VAULT))
            {
                continue;
            }
            emg.pos = *di;
            place_monster(emg, true);
            break;
        }
    }
    return boss;
}

void dce_district_populate()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return;
    const int floor = dce_floor_of(here);
    const bool roaming = floor >= 2;

    // Neighborhood boss.
    monster_type bt = MONS_NO_MONSTER;
    if (floor == 1)
    {
        // Introductory floor: the boss is a local creature a new crawler
        // can beat (ordinary Dungeon fare by D:3-5, HD 3-5 by map), made
        // tougher below; the district's own boss kinds come later.
        const int cap = 3 + _map_index(here);
        vector<monster_type> ok;
        for (monster_type b : d->bosses)
            if (_intro_ok(b, cap, _map_index(here) + 1))
                ok.push_back(b);
        if (ok.empty())
        {
            int best = 0;
            for (const auto &e : d->pop)
            {
                const int hd = mons_class_hit_dice(e.first);
                if (hd >= best && !mons_class_is_stationary(e.first)
                    && !mons_class_is_zombified(e.first)
                    && _intro_ok(e.first, cap, _map_index(here) + 1))
                {
                    if (hd > best)
                        ok.clear();
                    best = hd;
                    ok.push_back(e.first);
                }
            }
        }
        if (!ok.empty())
            bt = ok[random2(ok.size())];
    }
    else if (!d->bosses.empty())
        bt = d->bosses[random2(d->bosses.size())];
    if (bt == MONS_NO_MONSTER)
    {
        level_id deeper = here;
        deeper.depth = min(deeper.depth + (floor == 1 ? 1 : 3), 15);
        for (int t = 0; t < 30; ++t)
        {
            bt = pick_monster(deeper, mons_class_is_stationary);
            if (bt != MONS_NO_MONSTER && !mons_is_unique(bt))
                break;
        }
    }
    if (bt != MONS_NO_MONSTER)
    {
        if (monster *boss = _place_boss(bt, RANK_NEIGHBORHOOD, roaming,
                                        d->boss_title))
        {
            env.properties[LVL_BOSS_MID] = (int)boss->mid;
            you.props[BOSSES_KEY].get_table()[here.describe()]
                = boss->full_name(DESC_PLAIN);
        }
    }

    // Borough boss: one per floor from Floor 2, roaming the middle district.
    if (floor >= 2 && _map_index(here) == 1)
    {
        static const monster_type borough[] =
            { MONS_OGRE, MONS_ORC_KNIGHT, MONS_BLACK_BEAR, MONS_MUTANT_HULK };
        _place_boss(RANDOM_ELEMENT(borough), RANK_BOROUGH, true,
                    "Borough Boss");
    }
    // City boss: one per floor from Floor 3, in the last district.
    if (floor >= 3 && _map_index(here) == FLOOR_MAPS - 1)
    {
        static const monster_type city[] =
            { MONS_TWO_HEADED_OGRE, MONS_ORC_HIGH_PRIEST, MONS_ETTIN };
        _place_boss(floor >= 4 ? RANDOM_ELEMENT(city) : MONS_TWO_HEADED_OGRE,
                    RANK_CITY, true, "City Boss");
    }
    // Province boss: Floor 5's final district.
    if (floor >= 5 && _map_index(here) == FLOOR_MAPS - 1)
        _place_boss(MONS_DEEP_TROLL, RANK_PROVINCE, false, "Province Boss");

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
    if (rank == RANK_NEIGHBORHOOD && !dce_district_cleared(level_id::current()))
    {
        dsys_say("Bring it down and this district stops getting new "
                 "residents. The current ones will stay, of course.");
    }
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

    if (env.properties.exists(LVL_BOSS_MID)
        && env.properties[LVL_BOSS_MID].get_int() == (int)mons.mid)
    {
        env.properties[LVL_CLEARED] = true;
        you.props[CLEARED_KEY].get_table()[here.describe()] = you.num_turns;
        mprf(MSGCH_GOD, "<cyan>%s is cleared: no more residents will arrive.</cyan>",
             dce_district_name(here).c_str());
    }
}

bool dce_district_cleared(const level_id &lid)
{
    return you.props.exists(CLEARED_KEY)
           && you.props[CLEARED_KEY].get_table().exists(lid.describe());
}

// ---------------------------------------------------------------------------
// Replenishment, arrival, boss encounters
// ---------------------------------------------------------------------------

static void _replenish()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d || env.properties.exists(LVL_CLEARED))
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

void dce_district_arrived()
{
    const level_id here = level_id::current();
    const district_def *d = _district_for(here);
    if (!d)
        return;
    CrawlHashTable &visited = you.props[VISITED_KEY].get_table();
    const string key = here.describe();
    if (visited.exists(key))
        return;
    visited[key] = you.num_turns;

    const int floor = dce_floor_of(here);
    mprf(MSGCH_GOD, "<cyan>Floor %d, district %d of %d: %s.</cyan>", floor,
         _map_index(here) + 1, FLOOR_MAPS, d->name);
    mpr(d->arrival);
    dsys_award("district", d->name);
    if (you.props.exists(BOSSES_KEY)
        && you.props[BOSSES_KEY].get_table().exists(key))
    {
        mprf(MSGCH_GOD, "<cyan>Its neighborhood boss is %s.</cyan>",
             you.props[BOSSES_KEY].get_table()[key].get_string().c_str());
    }
    if (_map_index(here) == FLOOR_MAPS - 1)
        mprf("The stairwell down to Floor %d is somewhere in this district.",
             floor + 1);
    else
        mpr("Passages lead on to the floor's other districts.");
}

void dce_district_turn()
{
    if (!dce_in_district())
        return;
    _replenish();

    // Boss encounters, and the first sighting of a descent stairwell.
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (dce_boss_rank(**mi) && you.can_see(**mi))
            dce_boss_noticed(**mi);

    const level_id here = level_id::current();
    if (_map_index(here) == FLOOR_MAPS - 1
        && !env.properties.exists("dce_descent_seen"))
    {
        for (radius_iterator ri(you.pos(), LOS_NO_TRANS); ri; ++ri)
        {
            if (feat_is_stone_stair_down(env.grid(*ri)) && you.see_cell(*ri))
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
    const string key = here.describe();
    out.emplace_back(dce_place_label(false), d->arrival);
    string boss = "unknown";
    if (you.props.exists(BOSSES_KEY)
        && you.props[BOSSES_KEY].get_table().exists(key))
    {
        boss = you.props[BOSSES_KEY].get_table()[key].get_string();
    }
    out.emplace_back("Neighborhood boss",
                     boss + (dce_district_cleared(here)
                             ? " - defeated; no new arrivals"
                             : " - alive; residents keep arriving"));
    // Other districts of this floor.
    const int floor = dce_floor_of(here);
    for (int m = 0; m < FLOOR_MAPS; ++m)
    {
        level_id other(BRANCH_DUNGEON, (floor - 1) * FLOOR_MAPS + m + 1);
        if (other == here)
            continue;
        const bool visited = you.props.exists(VISITED_KEY)
            && you.props[VISITED_KEY].get_table().exists(other.describe());
        out.emplace_back(make_stringf("District %d", m + 1),
                         visited ? dce_district_name(other)
                                   + (dce_district_cleared(other)
                                      ? " (cleared)" : "")
                                 : string("not yet visited"));
    }
    return out;
}
