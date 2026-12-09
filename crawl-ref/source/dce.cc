/**
 * @file
 * @brief Dungeon Crawl Experience (Milestone 04): sponsor data, interactive
 *        stations and the Lua helpers the Kettleworks content uses.
 *
 * The browser shell runs the sponsor phase and passes its choices in the
 * environment variable DCE_SPONSOR ("key=value;key=value"). A new character
 * hands them to dlua (dce.lua), which keeps them in dgn.persist, so they are
 * saved with the game without any change to the save format.
 *
 * Stations are map cells with a Lua properties marker "dce_station" = id. When
 * the player stands on or next to one, the interface lists its options (from
 * dce.lua) and the control message "dce_act" runs one; the content decides
 * whether that takes a turn.
**/

#include "AppHdr.h"

#include "dce.h"

#include <cstdio>
#include <cstdlib>

#include "act-iter.h"
#include "attitude-change.h"
#include "fight.h"
#include "ouch.h"
#include "cluautil.h"
#include "coordit.h"
#include "dlua.h"
#include "env.h"
#include "item-prop.h"
#include "items.h"
#include "json.h"
#include "json-wrapper.h"
#include "libutil.h"
#include "map-knowledge.h"
#include "mapmark.h"
#include "monster.h"
#include "player.h"
#include "player-equip.h"
#include "shout.h"
#include "state.h"
#include "stringutil.h"
#include "view.h"
#include "beam.h"
#include "cloud.h"
#include "item-name.h"
#include "mapdef.h"
#include "mon-behv.h"
#include "mon-death.h"
#include "ng-setup.h"
#include "skills.h"
#include "spl-damage.h"
#include "terrain.h"
#include "tilepick.h"
#include "unwind.h"
#include <deque>
#include <set>
#ifdef USE_TILE_WEB
#include "tileweb.h"
#endif

static const char *STATION_KEY = "dce_station";

bool dce_sponsored()
{
    lua_stack_cleaner cln(dlua);
    bool active = false;
    if (dlua.callfn("dce_sponsored", 0, 1))
        dlua.fnreturns(">b", &active);
    return active;
}

// The browser writes the sponsor's choices here before a new game starts
// (its runtime reads the process environment only once, at start-up).
static const char *SPONSOR_FILE = "/dce-sponsor.txt";

// Read once per new game: the background (ng-setup) needs it before
// dce_new_game hands it to Lua; the file is removed on reading.
static string s_sponsor;
static bool s_sponsor_read = false;

static string _sponsor_data()
{
    if (s_sponsor_read)
        return s_sponsor;
    string data;
    if (FILE *f = fopen(SPONSOR_FILE, "r"))
    {
        char buf[1024];
        const size_t n = fread(buf, 1, sizeof(buf) - 1, f);
        fclose(f);
        data.assign(buf, n);
        remove(SPONSOR_FILE);
    }
    if (data.empty())
        if (const char *raw = getenv("DCE_SPONSOR"))
            data = raw;
    s_sponsor = trimmed_string(data);
    s_sponsor_read = true;
    return s_sponsor;
}

static const char *ACTIVE_KEY = "dce_active";

bool dce_world_active()
{
    return you.props.exists(ACTIVE_KEY);
}

void dce_new_game()
{
    const string raw = _sponsor_data();
    // The next new game (native test scripts) reads afresh.
    s_sponsor_read = false;
    s_sponsor.clear();
    lua_stack_cleaner cln(dlua);
    if (!dlua.callfn("dce_new_game", "s", raw.c_str()))
        mprf(MSGCH_ERROR, "dce_new_game: %s", dlua.error.c_str());
    dce_restore_title();
}

bool dce_give_background()
{
    const string raw = _sponsor_data();
    if (raw.empty())
        return false;
    lua_stack_cleaner cln(dlua);
    bool done = false;
    if (!dlua.callfn("dce_give_background", "s>b", raw.c_str(), &done))
    {
        mprf(MSGCH_ERROR, "dce_give_background: %s", dlua.error.c_str());
        return false;
    }
    return done;
}

void dce_restore_title()
{
    lua_stack_cleaner cln(dlua);
    string title;
    if (!dlua.callfn("dce_title", ">s", &title))
        return;
    if (!title.empty())
        you.chr_class_name = title;
}

/// Stations on or next to the player, as "id@x,y" separated by ';'.
static string _stations_near_player()
{
    string list;
    if (!in_bounds(you.pos()))
        return list;
    for (radius_iterator ri(you.pos(), 1, C_SQUARE); ri; ++ri)
    {
        const string id = env.markers.property_at(*ri, MAT_ANY, STATION_KEY);
        if (id.empty())
            continue;
        if (!list.empty())
            list += ';';
        list += make_stringf("%s@%d,%d", id.c_str(), ri->x, ri->y);
    }
    return list;
}

string dce_ui_json()
{
    if (!you.on_current_level || crawl_state.generating_level)
        return "";
    lua_stack_cleaner cln(dlua);
    const string near = _stations_near_player();
    string out;
    if (!dlua.callfn("dce_ui", "s>s", near.c_str(), &out))
    {
        // Reported once per distinct error, so a content bug is visible.
        static string last_error;
        if (dlua.error != last_error)
        {
            last_error = dlua.error;
            mprf(MSGCH_ERROR, "dce_ui: %s", dlua.error.c_str());
        }
        return "";
    }
    return out;
}

bool dce_handle_act(const JsonNode *node)
{
    JsonWrapper id = json_find_member(node, "id");
    JsonWrapper opt = json_find_member(node, "opt");
    if (!id.node || id->tag != JSON_STRING || !opt.node
        || opt->tag != JSON_STRING)
    {
        return false;
    }
    // Only a station on or next to the player can be used.
    coord_def where;
    bool found = false;
    for (radius_iterator ri(you.pos(), 1, C_SQUARE); ri; ++ri)
        if (env.markers.property_at(*ri, MAT_ANY, STATION_KEY) == id->string_)
        {
            where = *ri;
            found = true;
            break;
        }
    if (!found)
        return false;

    lua_stack_cleaner cln(dlua);
    if (!dlua.callfn("dce_act", "ssdd", id->string_, opt->string_,
                     where.x, where.y))
    {
        mprf(MSGCH_ERROR, "dce_act: %s", dlua.error.c_str());
    }
    return true;
}

bool dce_handle_box(const JsonNode *node)
{
    JsonWrapper id = json_find_member(node, "id");
    if (!id.node || id->tag != JSON_STRING || !dce_world_active())
        return false;
    lua_stack_cleaner cln(dlua);
    bool sent = false;
    if (!dlua.callfn("dce_box", "s>b", id->string_, &sent))
        mprf(MSGCH_ERROR, "dce_box: %s", dlua.error.c_str());
    return sent;
}

// ---------------------------------------------------------------------------
// dlua library "dce"
// ---------------------------------------------------------------------------

/// What the browser receives (dce_ui_json), for tests of the C++ path.
LUAFN(dce_ui_json_lua)
{
    lua_pushstring(ls, dce_ui_json().c_str());
    return 1;
}

/// The action used the player's turn.
LUAFN(dce_take_turn)
{
    UNUSED(ls);
    you.turn_is_over = true;
    return 0;
}

/// Reveals the map around the player (radius, default the whole level).
LUAFN(dce_map_level)
{
    const int radius = lua_isnumber(ls, 1) ? luaL_safe_checkint(ls, 1) : 1000;
    magic_mapping(radius, 100, true, true, true, false, false);
    return 0;
}

LUAFN(dce_contaminate)
{
    contaminate_player(luaL_safe_checkint(ls, 1), true, true);
    return 0;
}

static const pair<const char*, brand_type> _brands[] =
{
    { "electrocution", SPWPN_ELECTROCUTION },
    { "flaming",       SPWPN_FLAMING },
    { "freezing",      SPWPN_FREEZING },
    { "venom",         SPWPN_VENOM },
    { "protection",    SPWPN_PROTECTION },
    { "heavy",         SPWPN_HEAVY },
};

/// Gives the wielded weapon a brand if it has none. Returns its new name, or
/// nil (nothing wielded, an artefact, or already branded).
LUAFN(dce_brand_weapon)
{
    const string want = luaL_checkstring(ls, 1);
    item_def *weapon = you.weapon();
    if (!weapon || !is_weapon(*weapon) || is_artefact(*weapon)
        || get_weapon_brand(*weapon) != SPWPN_NORMAL)
    {
        return 0;
    }
    for (const auto &b : _brands)
        if (want == b.first)
        {
            set_item_ego_type(*weapon, OBJ_WEAPONS, b.second);
            you.wield_change = true;
            lua_pushstring(ls, weapon->name(DESC_YOUR).c_str());
            return 1;
        }
    return 0;
}

/// Adds to the enchantment of the body armour (up to +4). Returns its name.
LUAFN(dce_enchant_armour)
{
    const int by = luaL_safe_checkint(ls, 1);
    item_def *armour = you.body_armour();
    if (!armour || is_artefact(*armour) || armour->plus >= 4)
        return 0;
    armour->plus = min(4, armour->plus + by);
    you.redraw_armour_class = true;
    lua_pushstring(ls, armour->name(DESC_YOUR).c_str());
    return 1;
}

/// Name of the wielded weapon, or nil.
LUAFN(dce_weapon_name)
{
    const item_def *weapon = you.weapon();
    if (!weapon)
        return 0;
    lua_pushstring(ls, weapon->name(DESC_YOUR).c_str());
    return 1;
}

static mon_attitude_type _attitude(const string &name)
{
    if (name == "friendly")
        return ATT_FRIENDLY;
    if (name == "peaceful")
        return ATT_GOOD_NEUTRAL;
    if (name == "neutral")
        return ATT_NEUTRAL;
    return ATT_HOSTILE;
}

/// Sets the attitude of every monster on the level whose name contains the
/// text. Returns how many changed.
LUAFN(dce_set_attitude)
{
    const string part = luaL_checkstring(ls, 1);
    const mon_attitude_type att = _attitude(luaL_checkstring(ls, 2));
    int n = 0;
    for (monster_iterator mi; mi; ++mi)
    {
        if ((mi->mname.find(part) == string::npos
             && mi->name(DESC_PLAIN, true).find(part) == string::npos)
            || mi->attitude == att)
        {
            continue;
        }
        mi->attitude = att;
        if (att == ATT_FRIENDLY)
            mi->flags |= MF_NO_REWARD;
        mons_att_changed(*mi);
        if (att != ATT_HOSTILE)
            mi->foe = MHITNOT;
        n++;
    }
    lua_pushnumber(ls, n);
    return 1;
}

/// Living monsters on the level whose name contains the text: count, and the
/// attitude of the first one ("hostile", "friendly", "peaceful", "neutral").
LUAFN(dce_count_named)
{
    const string part = luaL_checkstring(ls, 1);
    int n = 0;
    string att;
    for (monster_iterator mi; mi; ++mi)
    {
        if (mi->mname.find(part) == string::npos
            && mi->name(DESC_PLAIN, true).find(part) == string::npos)
        {
            continue;
        }
        if (!n)
        {
            att = mi->friendly() ? "friendly"
                : mi->attitude == ATT_GOOD_NEUTRAL ? "peaceful"
                : mi->neutral() ? "neutral" : "hostile";
        }
        n++;
    }
    lua_pushnumber(ls, n);
    lua_pushstring(ls, att.c_str());
    return 2;
}

/// Sends an event (JSON text) to the browser interface: sponsor messages,
/// screen effects, sounds. Ignored by other front ends.
LUAFN(dce_event)
{
#ifdef USE_TILE_WEB
    const string json = luaL_checkstring(ls, 1);
    tiles.send_message("{\"msg\":\"dce_event\",\"data\":%s}", json.c_str());
#else
    UNUSED(ls);
#endif
    return 0;
}

/// Whether the environment variable names a test run (native tools).
LUAFN(dce_getenv)
{
    const char *v = getenv(luaL_checkstring(ls, 1));
    if (!v)
        return 0;
    lua_pushstring(ls, v);
    return 1;
}

/// An electric shock at a cell: damage to whoever stands there, reduced by
/// electricity resistance. Returns the damage dealt.
LUAFN(dce_shock)
{
    const coord_def c(luaL_safe_checkint(ls, 1), luaL_safe_checkint(ls, 2));
    const int raw = luaL_safe_checkint(ls, 3);
    const string what = lua_isstring(ls, 4) ? lua_tostring(ls, 4)
                                              : "an electrified pool";
    int dealt = 0;
    if (!in_bounds(c))
        return 0;
    if (c == you.pos())
    {
        dealt = resist_adjust_damage(&you, BEAM_ELECTRICITY, raw);
        if (dealt > 0)
        {
            mprf("You are jolted by %s!", what.c_str());
            ouch(dealt, KILLED_BY_SOMETHING, MID_NOBODY, what.c_str());
        }
    }
    else if (monster *mon = monster_at(c))
    {
        dealt = resist_adjust_damage(mon, BEAM_ELECTRICITY, raw);
        if (dealt > 0)
        {
            if (you.can_see(*mon))
                mprf("%s is jolted!", mon->name(DESC_THE).c_str());
            mon->hurt(nullptr, dealt, BEAM_ELECTRICITY, KILLED_BY_BEAM);
        }
    }
    lua_pushnumber(ls, dealt);
    return 1;
}


// ---------------------------------------------------------------------------
// Milestone 05: conduction, devices and deeds
// ---------------------------------------------------------------------------

static const char *DEVICE_KEY = "dce_device";
static bool s_conducting = false;

/// Tells the content that a device was wetted or shocked.
static void _device_event(const string &id, const char *what,
                          const coord_def &c)
{
    lua_stack_cleaner cln(dlua);
    if (!dlua.callfn("dce_device", "ssdd", id.c_str(), what, c.x, c.y))
        mprf(MSGCH_ERROR, "dce_device: %s", dlua.error.c_str());
}

int dce_conduct(const coord_def &origin, int raw, const actor *agent,
                const string &source, int maxdist, int cap, const actor *skip,
                const actor *skip2)
{
    if (s_conducting || !in_bounds(origin) || raw <= 0
        || !feat_is_water(env.grid(origin)))
    {
        return 0;
    }
    unwind_bool guard(s_conducting, true);

    // The connected water within reach (8-way, like movement).
    vector<coord_def> pool;
    set<coord_def> seen = { origin };
    deque<coord_def> todo = { origin };
    while (!todo.empty() && (int)pool.size() < cap)
    {
        const coord_def c = todo.front();
        todo.pop_front();
        pool.push_back(c);
        for (adjacent_iterator ai(c); ai; ++ai)
        {
            if (seen.count(*ai) || !in_bounds(*ai)
                || !feat_is_water(env.grid(*ai))
                || grid_distance(origin, *ai) > maxdist)
            {
                continue;
            }
            seen.insert(*ai);
            todo.push_back(*ai);
        }
    }

    bool visible = false;
    for (const coord_def &c : pool)
        if (you.see_cell(c))
        {
            visible = true;
            flash_tile(c, LIGHTCYAN, 0);
        }
    if (visible)
    {
        mprf(MSGCH_WARN, "Electricity races through the water!");
        animation_delay(200, true);
        view_clear_overlays();
    }
    else
        mprf(MSGCH_SOUND, "You hear a crackle over water.");
    // Playtest pass: the charged water keeps sparking for a turn or two
    // (DCSS's harmless "sparks" cloud), so a player who blinked still sees
    // which water was live.
    for (const coord_def &c : pool)
        if (!cloud_at(c))
            place_cloud(CLOUD_ELECTRICITY, c, 2, nullptr);

    // Who stands in it.
    vector<actor*> victims;
    for (const coord_def &c : pool)
        if (actor *a = actor_at(c))
            if (a != skip && a != skip2 && !a->airborne())
                victims.push_back(a);

    int hits = 0, kills = 0;
    const bool by_you = agent && agent->is_player();
    for (actor *a : victims)
    {
        if (!a->alive())
            continue;
        const int dist = grid_distance(origin, a->pos());
        const int dmg = max(1, raw * max(40, 100 - 15 * dist) / 100);
        const int dealt = resist_adjust_damage(a, BEAM_ELECTRICITY, dmg);
        if (dealt <= 0)
        {
            if (a->is_player())
                mpr("The current runs over you harmlessly.");
            continue;
        }
        hits++;
        if (a->is_player())
        {
            mprf("You are jolted by %s!", source.c_str());
            ouch(dealt, KILLED_BY_SOMETHING, MID_NOBODY, source.c_str());
            continue;
        }
        monster *mon = a->as_monster();
        if (you.can_see(*mon))
            mprf("%s is jolted!", mon->name(DESC_THE).c_str());
        mon->props["dce_conducted"] = by_you ? 1 : 2;
        mon->hurt(agent, dealt, BEAM_ELECTRICITY, KILLED_BY_BEAM, "",
                  source);
        if (!mon->alive())
            kills++;
        else
        {
            mon->props.erase("dce_conducted");
            if (agent)
                behaviour_event(mon, ME_WHACK, const_cast<actor*>(agent));
        }
    }

    // Machinery touching the charged water.
    set<string> devices;
    for (const coord_def &c : pool)
        for (radius_iterator ri(c, 1, C_SQUARE); ri; ++ri)
        {
            const string id = env.markers.property_at(*ri, MAT_ANY,
                                                      DEVICE_KEY);
            if (!id.empty() && !devices.count(id))
            {
                devices.insert(id);
                _device_event(id, "shock", *ri);
            }
        }

    lua_stack_cleaner cln(dlua);
    dlua.callfn("dce_on_conduct", "ddbds", hits, kills, by_you,
                (int)pool.size(), source.c_str());
    return hits;
}

bool dce_beam_cell(const bolt &beam, const coord_def &c)
{
    if (!dce_world_active() || s_conducting)
        return false;
    if (!in_bounds(c))
        return false;
    const string id = env.markers.property_at(c, MAT_ANY, DEVICE_KEY);
    if (!id.empty())
        _device_event(id, "shock", c);
    if (!feat_is_water(env.grid(c)))
        return false;
    const int raw = beam.damage.roll() * 2 / 3;
    // The actor in this cell and the beam's target take the beam itself,
    // not the current as well.
    const actor *target = in_bounds(beam.target) ? actor_at(beam.target)
                                                 : nullptr;
    dce_conduct(c, raw, beam.agent(), "a " + beam.name + " in the water", 5,
                40, actor_at(c), target);
    return true;
}

bool dce_shock_device(const coord_def &c)
{
    if (!dce_world_active() || s_conducting || !in_bounds(c))
        return false;
    const string id = env.markers.property_at(c, MAT_ANY, DEVICE_KEY);
    if (id.empty())
        return false;
    _device_event(id, "shock", c);
    return true;
}

void dce_monster_died(const monster &mons, int killer_raw, int killer_index)
{
    if (!dce_world_active())
        return;
    const killer_type killer = static_cast<killer_type>(killer_raw);
    string by = "other";
    string killer_name;
    if (mons.props.exists("dce_conducted"))
        by = mons.props["dce_conducted"].get_int() == 1 ? "conduct" : "current";
    else if (YOU_KILL(killer))
        by = "you";
    else if (MON_KILL(killer) && !invalid_monster_index(killer_index))
    {
        const monster &k = env.mons[killer_index];
        if (k.alive() || k.type != MONS_NO_MONSTER)
        {
            killer_name = k.name(DESC_PLAIN, true);
            by = k.friendly() ? "ally" : "monster";
        }
    }
    const string att = mons.friendly() ? "friendly"
                     : mons.attitude == ATT_GOOD_NEUTRAL ? "peaceful"
                     : mons.neutral() ? "neutral" : "hostile";
    lua_stack_cleaner cln(dlua);
    if (!dlua.callfn("dce_on_kill", "sdssssb",
                     mons.name(DESC_PLAIN, true).c_str(),
                     mons.get_experience_level(), by.c_str(),
                     killer_name.c_str(), att.c_str(),
                     mons.mname.c_str(), mons.is_summoned()))
    {
        mprf(MSGCH_ERROR, "dce_on_kill: %s", dlua.error.c_str());
    }
}

// --- Lua helpers for Earth backgrounds (only during character creation) ---

/// Gives an item from a spec ("potion of curing q:2") as starting kit.
LUAFN(dce_give)
{
    item_list items;
    const string err = items.add_item(luaL_checkstring(ls, 1));
    if (!err.empty() || !items.size())
        return luaL_error(ls, "bad item spec: %s", err.c_str());
    const item_spec spec = items.get_item(0);
    int plus = 0;
    if (spec.props.exists(PLUS_KEY))
        plus = spec.props[PLUS_KEY];
    if (spec.props.exists(CHARGES_KEY))
        plus = spec.props[CHARGES_KEY];
    item_def *item = newgame_make_item(spec.base_type, spec.sub_type,
                                       max(spec.qty, 1), plus, spec.ego);
    lua_pushboolean(ls, item != nullptr);
    return 1;
}

/// Sets a starting skill level (converted to points by the new-game code).
LUAFN(dce_set_skill)
{
    const skill_type sk = str_to_skill_safe(luaL_checkstring(ls, 1));
    if (sk == SK_NONE)
        return luaL_error(ls, "unknown skill");
    you.skills[sk] = luaL_safe_checkint(ls, 2);
    return 0;
}

LUAFN(dce_set_stats)
{
    you.base_stats[STAT_STR] = luaL_safe_checkint(ls, 1);
    you.base_stats[STAT_INT] = luaL_safe_checkint(ls, 2);
    you.base_stats[STAT_DEX] = luaL_safe_checkint(ls, 3);
    return 0;
}

/// Knows every kind of potion (or scroll) by sight.
LUAFN(dce_know_all)
{
    const string what = luaL_checkstring(ls, 1);
    const object_class_type cls = what == "scroll" ? OBJ_SCROLLS : OBJ_POTIONS;
    const int n = cls == OBJ_SCROLLS ? (int)NUM_SCROLLS : (int)NUM_POTIONS;
    for (int i = 0; i < n; i++)
        identify_item_type(cls, i);
    return 0;
}

/// Temporary shallow water on an open floor cell (like a phial's splash).
LUAFN(dce_flood)
{
    const coord_def c(luaL_safe_checkint(ls, 1), luaL_safe_checkint(ls, 2));
    const int dur = luaL_safe_checkint(ls, 3);
    bool done = false;
    if (in_bounds(c) && env.grid(c) == DNGN_FLOOR)
    {
        temp_change_terrain(c, DNGN_SHALLOW_WATER, dur, TERRAIN_CHANGE_FLOOD);
        done = true;
    }
    lua_pushboolean(ls, done);
    return 1;
}

/// Electricity into water at a cell: conduct(x, y, raw, maxdist, cap,
/// source, by_player). Returns how many were hit.
LUAFN(dce_conduct_lua)
{
    const coord_def c(luaL_safe_checkint(ls, 1), luaL_safe_checkint(ls, 2));
    const int raw = luaL_safe_checkint(ls, 3);
    const int maxdist = luaL_safe_checkint(ls, 4);
    const int cap = luaL_safe_checkint(ls, 5);
    const string source = lua_isstring(ls, 6) ? lua_tostring(ls, 6)
                                              : "a live current";
    const bool by_you = lua_toboolean(ls, 7);
    lua_pushnumber(ls, dce_conduct(c, raw, by_you ? &you : nullptr, source,
                                   maxdist, cap));
    return 1;
}

/// Whether a cell holds water (permanent or temporary).
LUAFN(dce_is_water)
{
    const coord_def c(luaL_safe_checkint(ls, 1), luaL_safe_checkint(ls, 2));
    lua_pushboolean(ls, in_bounds(c) && feat_is_water(env.grid(c)));
    return 1;
}

/// The player's title ("Electrician"), shown wherever the job name is.
LUAFN(dce_set_title)
{
    you.chr_class_name = luaL_checkstring(ls, 1);
    return 0;
}

/// Marks this game as sponsored (or not): the world rules follow.
LUAFN(dce_set_active)
{
    if (lua_toboolean(ls, 1))
        you.props[ACTIVE_KEY] = true;
    else
        you.props.erase(ACTIVE_KEY);
    return 0;
}

/// The player's title as shown (tests).
LUAFN(dce_title_lua)
{
    lua_pushstring(ls, you.chr_class_name.c_str());
    return 1;
}

/// Names of the items in the pack, joined by "|" (tests).
LUAFN(dce_inv)
{
    string names;
    for (const item_def &item : you.inv)
        if (item.defined())
            names += item.name(DESC_PLAIN, false, true) + "|";
    lua_pushstring(ls, names.c_str());
    return 1;
}

/// Fires a lightning bolt from the player at a cell (tests of the beam
/// path; content never calls this).
LUAFN(dce_test_bolt)
{
    const coord_def target(luaL_safe_checkint(ls, 1), luaL_safe_checkint(ls, 2));
    const int power = luaL_safe_checkint(ls, 3);
    bolt beam;
    zappy(ZAP_LIGHTNING_BOLT, power, false, beam);
    beam.source = you.pos();
    beam.target = target;
    beam.set_agent(&you);
    beam.range = LOS_RADIUS;
    beam.fire();
    return 0;
}

// Tests only: the player zaps a lightning rod's thunderbolt at a cell.
LUAFN(dce_test_rod)
{
    const coord_def target(luaL_safe_checkint(ls, 1), luaL_safe_checkint(ls, 2));
    const int power = luaL_safe_checkint(ls, 3);
    PLUARET(boolean, cast_thunderbolt(&you, power, target, false)
                     == spret::success);
}

static const struct luaL_Reg dce_dlib[] =
{
    { "test_rod",       dce_test_rod },
    { "take_turn",      dce_take_turn },
    { "ui_json",        dce_ui_json_lua },
    { "map_level",      dce_map_level },
    { "contaminate",    dce_contaminate },
    { "brand_weapon",   dce_brand_weapon },
    { "enchant_armour", dce_enchant_armour },
    { "weapon_name",    dce_weapon_name },
    { "set_attitude",   dce_set_attitude },
    { "count_named",    dce_count_named },
    { "event",          dce_event },
    { "getenv",         dce_getenv },
    { "shock",          dce_shock },
    { "give",           dce_give },
    { "set_skill",      dce_set_skill },
    { "set_stats",      dce_set_stats },
    { "know_all",       dce_know_all },
    { "flood",          dce_flood },
    { "conduct",        dce_conduct_lua },
    { "is_water",       dce_is_water },
    { "set_title",      dce_set_title },
    { "set_active",     dce_set_active },
    { "title",          dce_title_lua },
    { "inv",            dce_inv },
    { "test_bolt",      dce_test_bolt },
    { nullptr, nullptr }
};

void dluaopen_dce(lua_State *ls)
{
    luaL_newlib(ls, dce_dlib);
    lua_setglobal(ls, "dce");
}
