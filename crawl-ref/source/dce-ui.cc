/**
 * @file
 * @brief Browser interface data (presentation only). See dce-ui.h.
 *
 * Read-only views of the crawler (attributes, prior occupation), the known
 * part of the district network, companions and contracts, plus engine events
 * the interface animates: creature damage and deaths, terrain changes in
 * view, reward box reveals and boss sightings. Events are found by comparing
 * game state between screen updates; nothing is hooked into gameplay code and
 * nothing here is saved.
**/

#include "AppHdr.h"

#ifdef USE_TILE_WEB

#include "dce-ui.h"

#include <map>
#include <set>

#include "act-iter.h"
#include "artefact.h"
#include "coordit.h"
#include "describe.h"
#include "directn.h"
#include "dsystem.h"
#include "env.h"
#include "equipment-slot.h"
#include "item-name.h"
#include "item-prop.h"
#include "items.h"
#include "level-id.h"
#include "mon-info.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "player-equip.h"
#include "skills.h"
#include "species.h"
#include "spl-util.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "tilepick.h"
#include "tileweb.h"
#include "traps.h"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

static void _write_tile(const char *name, tileidx_t tile)
{
    tiles.json_open_array(name);
    const tileidx_t base = tileidx_known_base_item(tile);
    if (base)
        tiles.json_write_int(base);
    tiles.json_write_int(tile);
    tiles.json_close_array();
}

/// Interface rarity of an item from what the crawler knows about it:
/// 0 common, 1 uncommon, 2 rare, 3 artefact, 4 unique; -1 unidentified.
static int _rarity(const item_def &item)
{
    if (is_unrandom_artefact(item))
        return 4;
    if (is_artefact(item))
        return item.is_identified() || is_random_artefact(item) ? 3 : -1;
    switch (item.base_type)
    {
    case OBJ_WEAPONS:
    case OBJ_ARMOUR:
    {
        if (!item.is_identified())
            return -1;
        const bool ego = item.base_type == OBJ_WEAPONS
                         ? get_weapon_brand(item) != SPWPN_NORMAL
                         : get_armour_ego_type(item) != SPARM_NORMAL;
        if (ego && item.plus >= 3)
            return 2;
        return ego || item.plus > 0 ? 1 : 0;
    }
    case OBJ_POTIONS:
    case OBJ_SCROLLS:
    {
        if (!item.is_identified())
            return -1;
        switch (consumable_rarity(item))
        {
        case RARITY_VERY_RARE:
        case RARITY_RARE:     return 2;
        case RARITY_UNCOMMON: return 1;
        default:              return 0;
        }
    }
    case OBJ_JEWELLERY:
    case OBJ_WANDS:
    case OBJ_STAVES:
    case OBJ_BOOKS:
    case OBJ_TALISMANS:
        return item.is_identified() ? 1 : -1;
    case OBJ_MISCELLANY:
        if (item.sub_type == MISC_REWARD_BOX)
            return min(4, item.plus / 2 + (item.plus >= 4 ? 1 : 0));
        return 1;
    default:
        return 0;
    }
}

/// The equipped item in the slot an item would go to, if any.
static const item_def *_worn_counterpart(const item_def &item)
{
    const equipment_slot slot = get_item_slot(item);
    if (slot == SLOT_UNUSED)
        return nullptr;
    const item_def *worn = you.equipment.get_first_slot_item(slot);
    return worn == &item ? nullptr : worn;
}

/// Numbers the interface compares: [label, value text, value number].
static vector<pair<string, int>> _item_numbers(const item_def &item)
{
    vector<pair<string, int>> out;
    const bool known = item.is_identified();
    if (is_weapon(item))
    {
        int rating = 0;
        damage_rating(&item, &rating);
        out.emplace_back("Damage rating", rating);
        out.emplace_back("Base damage", property(item, PWPN_DAMAGE));
        out.emplace_back("Base delay (tenths)", property(item, PWPN_SPEED));
        if (known)
            out.emplace_back("Enchantment", item.plus);
    }
    else if (item.base_type == OBJ_ARMOUR)
    {
        out.emplace_back("Base armour", property(item, PARM_AC));
        out.emplace_back("Evasion penalty", property(item, PARM_EVASION) / 10);
        if (known)
            out.emplace_back("Enchantment", item.plus);
    }
    return out;
}

// ---------------------------------------------------------------------------
// The "ui" fields
// ---------------------------------------------------------------------------

/// Maps on the current floor with a safe room the crawler has seen (this
/// session; the interface also remembers them).
static set<int> _safe_maps;
static int _safe_scan_turn = -1;
static level_id _safe_scan_level;

static void _note_safe_room_here()
{
    const level_id here = level_id::current();
    const int m = dce_world_map(here);
    if (m < 0 || _safe_maps.count(m))
        return;
    if (_safe_scan_turn == you.num_turns && _safe_scan_level == here)
        return;
    _safe_scan_turn = you.num_turns;
    _safe_scan_level = here;
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        if (env.map_knowledge(*ri).seen() && dce_safe_room_at(*ri))
        {
            _safe_maps.insert(m);
            return;
        }
    }
}

static int _world_int(const char *key, int m, int fallback)
{
    // Grid cells of the world record (dce-world.cc stores them per map).
    if (!you.props.exists("dce_world"))
        return fallback;
    const CrawlHashTable &w = you.props["dce_world"].get_table();
    if (!w.exists(key))
        return fallback;
    const CrawlVector &v = w[key].get_vector();
    return m >= 0 && m < (int)v.size() ? v[m].get_int() : fallback;
}

static void _write_world()
{
    tiles.json_open_object("world");
    const int here = dce_world_map(level_id::current());
    if (!dce_world_game() || here < 0)
    {
        tiles.json_close_object();
        return;
    }
    _note_safe_room_here();
    const int floor = dce_map_floor(here);
    tiles.json_write_int("floor", floor);
    tiles.json_write_int("here", here);
    tiles.json_write_int("game", (int) (you.birth_time % 1000000000));

    // Known maps: visited ones, and the far ends of entrances the crawler
    // has seen or used.
    const int n = dce_world_map_count();
    vector<int> state(n, 0); // 0 unknown, 1 known of, 2 visited
    for (int m = 0; m < n; ++m)
        if (dce_map_floor(m) == floor && you.level_visited(dce_map_level(m)))
            state[m] = 2;
    vector<int> links;
    for (int l = 0; l < dce_link_count(); ++l)
    {
        int a, b, kind;
        dce_link_ends(l, a, b, kind);
        if (dce_map_floor(a) != floor)
            continue;
        const bool known = kind == LINK_DESCENT
            ? dce_link_known(make_stringf("D%d", l))
            : dce_link_known(make_stringf("L%d", l))
              || (state[a] == 2 && state[b] == 2);
        if (!known)
            continue;
        links.push_back(l);
        if (kind != LINK_DESCENT)
        {
            if (state[a] == 0)
                state[a] = 1;
            if (state[b] == 0)
                state[b] = 1;
        }
    }

    tiles.json_open_array("maps");
    for (int m = 0; m < n; ++m)
    {
        if (!state[m])
            continue;
        tiles.json_open_object();
        tiles.json_write_int("i", m);
        tiles.json_write_string("d", dce_district_display_name(dce_map_district(m)));
        tiles.json_write_string("k", dce_map_district_key(m));
        tiles.json_write_int("cx", _world_int("m_cx", m, -1));
        tiles.json_write_int("cy", _world_int("m_cy", m, -1));
        tiles.json_write_bool("v", state[m] == 2);
        if (state[m] == 2)
        {
            const int flags = dce_map_flags(m);
            tiles.json_write_bool("side", flags & WMAP_OPTIONAL);
            tiles.json_write_bool("entry", flags & WMAP_ENTRY);
            tiles.json_write_bool("pit", flags & WMAP_PIT);
            tiles.json_write_bool("guild", flags & WMAP_GUILD);
            tiles.json_write_bool("clr", dce_district_key_cleared(dce_map_district_key(m)));
            tiles.json_write_bool("safe", _safe_maps.count(m) > 0);
        }
        tiles.json_close_object();
    }
    tiles.json_close_array();

    tiles.json_open_array("links");
    for (int l : links)
    {
        int a, b, kind;
        dce_link_ends(l, a, b, kind);
        tiles.json_open_object();
        tiles.json_write_int("a", a);
        tiles.json_write_int("b", kind == LINK_DESCENT ? -1 : b);
        tiles.json_write_int("k", kind);
        if (kind == LINK_DESCENT)
            tiles.json_write_int("to", dce_map_floor(b));
        tiles.json_close_object();
    }
    tiles.json_close_array();
    tiles.json_close_object();
}

static void _write_crawler()
{
    tiles.json_open_object("crawler");
    tiles.json_write_bool("active", dce_attributes_active());
    tiles.json_write_string("occupation", dce_occupation_name());
    tiles.json_write_string("race", species::name(you.species));
    tiles.json_write_string("cls", dce_class().empty() ? "" : you.chr_class_name);
    tiles.json_open_array("attrs");
    const int values[] = { you.strength(), you.dex(), dce_con(), you.intel(),
                           dce_cha() };
    for (int v : values)
        tiles.json_write_int(v);
    tiles.json_close_array();
    tiles.json_write_int("points", dce_attribute_points());
    tiles.json_write_bool("alloc", dce_allocation_unlocked());
    tiles.json_write_int("floor", dce_floor_here());
    tiles.json_write_string("district", dce_district_name(level_id::current()));
    tiles.json_write_bool("safe", dce_in_safe_room());

    // Permanent skill bonuses from equipment (dce-advance.cc).
    tiles.json_open_array("skill_bonus");
    for (skill_type sk = SK_FIRST_SKILL; sk < NUM_SKILLS; ++sk)
    {
        const int bonus = dce_equipment_skill_bonus(sk, 1);
        if (!bonus)
            continue;
        tiles.json_open_array();
        tiles.json_write_string(skill_name(sk));
        tiles.json_write_int(bonus);
        tiles.json_close_array();
    }
    tiles.json_close_array();

    // Survivors learn by doing: no experience allocation, no training
    // toggles (dce-skills.cc). Practical and social skills, whole roster.
    tiles.json_write_bool("use_based", dce_use_based_skills());
    tiles.json_open_array("pskills");
    const vector<pair<string, string>> uses = dce_pskill_lines(true);
    const vector<string> &ids = dce_pskill_ids();
    for (size_t i = 0; i < ids.size(); ++i)
    {
        tiles.json_open_object();
        tiles.json_write_string("id", ids[i]);
        tiles.json_write_string("name", dce_pskill_name(ids[i]));
        // l: permanent rank in tenths (progress toward the next rank as
        // the fraction); b: worn-equipment bonus; d: discovered.
        const int rank = dce_pskill_rank(ids[i]);
        const string prog = dce_skill_progress_text(ids[i]);
        const int have = atoi(prog.c_str());
        tiles.json_write_int("l", rank * 10
            + min(9, have * 10 / max(1, dce_skill_need(rank))));
        tiles.json_write_int("b", dce_pskill_bonus(ids[i]));
        tiles.json_write_bool("d", dce_skill_discovered(ids[i]));
        tiles.json_write_string("prog", prog);
        if (i < uses.size())
            tiles.json_write_string("use", uses[i].second);
        tiles.json_close_object();
    }
    tiles.json_close_array();
    // Combat and magic skills as survivors have them: whole permanent
    // ranks, practice toward the next, worn-equipment bonus.
    if (dce_use_based_skills())
    {
        tiles.json_open_array("cskills");
        for (skill_type sk = SK_FIRST_SKILL; sk < NUM_SKILLS; ++sk)
        {
            if (is_useless_skill(sk) || is_removed_skill(sk))
                continue;
            const string key = skill_name(sk);
            const int bonus = dce_equipment_skill_bonus(sk, 1);
            if (!dce_skill_discovered(key) && !bonus)
                continue;
            const int rank = you.skills[sk];
            const string prog = dce_skill_progress_text(key);
            tiles.json_open_object();
            tiles.json_write_string("name", key);
            tiles.json_write_int("r", rank);
            tiles.json_write_int("b", bonus);
            tiles.json_write_string("prog", prog);
            tiles.json_write_int("pct", min(99, atoi(prog.c_str()) * 100
                                             / max(1, dce_skill_need(rank))));
            tiles.json_close_object();
        }
        tiles.json_close_array();
    }
    tiles.json_close_object();
}

static void _write_companions(const coord_def &origin)
{
    tiles.json_open_array("companions");
    for (monster_iterator mi; mi; ++mi)
    {
        if (!dce_is_companion(**mi))
            continue;
        const bool seen = you.can_see(**mi);
        tiles.json_open_object();
        tiles.json_write_string("name", mi->name(DESC_PLAIN, true));
        tiles.json_write_string("kind", mons_type_name(mi->type, DESC_PLAIN));
        tiles.json_write_bool("seen", seen);
        if (seen)
        {
            const monster_info inf(*mi);
            tiles.json_write_string("health", inf.damage_desc());
            tiles.json_write_int("dam", inf.dam);
            tiles.json_write_int("x", mi->pos().x - origin.x);
            tiles.json_write_int("y", mi->pos().y - origin.y);
        }
        tiles.json_write_string("desc", dce_companion_description(**mi));
        tiles.json_close_object();
    }
    tiles.json_close_array();
}

static void _write_item_extras()
{
    tiles.json_open_object("inv_extra");
    for (int i = 0; i < ENDOFPACK; ++i)
    {
        const item_def &item = you.inv[i];
        if (!item.defined())
            continue;
        tiles.json_open_object(to_string(i));
        tiles.json_write_int("r", _rarity(item));
        tiles.json_write_int("slot", (int) get_item_slot(item));
        tiles.json_write_int("on", (int) you.equipment.find_equipped_slot(item));
        if (dsys_item_from_box(item))
            tiles.json_write_bool("box", true);
        if (item.is_type(OBJ_MISCELLANY, MISC_REWARD_BOX))
        {
            tiles.json_write_int("grade", item.plus);
            tiles.json_write_bool("opened", dsys_box_name(item).rfind("opened", 0) == 0);
        }
        tiles.json_close_object();
    }
    tiles.json_close_object();
}

void dce_ui_write_fields(const coord_def &origin)
{
    _write_crawler();
    _write_world();
    _write_companions(origin);
    tiles.json_open_array("contracts");
    for (const auto &line : dce_contract_lines())
    {
        tiles.json_open_object();
        tiles.json_write_string("title", line.first);
        tiles.json_write_string("text", line.second);
        tiles.json_close_object();
    }
    tiles.json_close_array();
    _write_item_extras();
}

// ---------------------------------------------------------------------------
// Events, found by comparing state between updates
// ---------------------------------------------------------------------------

namespace
{
    struct seen_mon
    {
        int hp;
        coord_def pos;
        string name;
    };

    struct box_snap
    {
        int slot;
        int rnd;
        int grade;
        string cat;
        string reason;
        tileidx_t tile;
        CrawlVector contents;
    };
}

static int64_t _game_id = -1;
static level_id _events_level;
static map<mid_t, seen_mon> _mons;
static map<int, int> _feats; // position code -> feature, cells in view
static vector<box_snap> _boxes;
static set<mid_t> _bosses_seen;
static vector<coord_def> _warned; // telegraphed cells last sent
static bool _boxes_ready = false;

static int _code(const coord_def &c)
{
    return c.x + c.y * GXM;
}

static string _box_entry_label(const CrawlHashTable &e)
{
    const string kind = e["kind"].get_string();
    const int n = e.exists("n") ? e["n"].get_int() : 0;
    const string what = e.exists("what") ? e["what"].get_string() : "";
    if (kind == "item")
        return e["item"].get_item().name(DESC_A);
    if (kind == "gold")
        return make_stringf("%d gold", n);
    if (kind == "skill")
        return make_stringf("+1 %s skill", skill_name(static_cast<skill_type>(n)));
    if (kind == "spell")
        return make_stringf("Spell: %s", spell_title(static_cast<spell_type>(n)));
    if (kind == "recipe")
        return "Recipe: " + dce_recipe_name(what);
    if (kind == "material")
        return dce_material_name(what, n);
    if (kind == "enhance")
        return what == "weapon" ? "Weapon enhancement" : "Armour enhancement";
    if (kind == "ability")
        return "An exceptional ability";
    return kind;
}

static bool _is_box(const item_def &it)
{
    return it.defined() && it.is_type(OBJ_MISCELLANY, MISC_REWARD_BOX);
}

static bool _box_opened(const item_def &it)
{
    return it.props.exists("box_opened");
}

/// Unopened boxes in the pack now.
static vector<box_snap> _snapshot_boxes(const vector<box_snap> &previous)
{
    vector<box_snap> out;
    for (int slot = 0; slot < ENDOFPACK; ++slot)
    {
        const item_def &it = you.inv[slot];
        if (!_is_box(it) || _box_opened(it))
            continue;
        bool reused = false;
        for (const box_snap &p : previous)
        {
            if (p.slot == slot && p.rnd == it.rnd && p.grade == it.plus)
            {
                out.push_back(p);
                reused = true;
                break;
            }
        }
        if (reused)
            continue;
        box_snap s;
        s.slot = slot;
        s.rnd = it.rnd;
        s.grade = it.plus;
        s.cat = it.props.exists("box_cat") ? it.props["box_cat"].get_string()
                                           : string("Adventurer");
        s.reason = it.props.exists("box_reason")
                   ? it.props["box_reason"].get_string() : string();
        s.tile = tileidx_item(it);
        if (it.props.exists("box_items")
            && it.props["box_items"].get_vector().get_type() == SV_HASH)
        {
            s.contents = it.props["box_items"].get_vector();
        }
        out.push_back(s);
    }
    return out;
}

/// A snapshot box lies unopened under the player (it was dropped).
static bool _box_dropped(const box_snap &s)
{
    for (stack_iterator si(you.pos()); si; ++si)
        if (_is_box(*si) && si->rnd == s.rnd && si->plus == s.grade
            && !_box_opened(*si))
        {
            return true;
        }
    return false;
}

/// The pack item a snapshot box became, or null if it left the pack.
static const item_def *_find_box(const box_snap &s)
{
    const item_def &same = you.inv[s.slot];
    if (_is_box(same) && same.rnd == s.rnd && same.plus == s.grade)
        return &same;
    for (const item_def &it : you.inv)
        if (_is_box(it) && it.rnd == s.rnd && it.plus == s.grade && _box_opened(it))
            return &it;
    return nullptr;
}

static void _write_box_event(const box_snap &s, const item_def *opened)
{
    // What is still waiting in the opened box (didn't fit in the pack).
    multiset<string> waiting;
    if (opened && opened->props.exists("box_items"))
        for (const auto &entry : opened->props["box_items"].get_vector())
        {
            const CrawlHashTable &e = entry.get_table();
            if (e["kind"].get_string() == "item")
                waiting.insert(e["item"].get_item().name(DESC_A));
        }

    tiles.json_open_object();
    tiles.json_write_string("t", "box");
    tiles.json_write_int("grade", s.grade);
    tiles.json_write_string("gname", dsys_box_tier_name(s.grade));
    tiles.json_write_string("cat", s.cat);
    tiles.json_write_string("reason", s.reason);
    _write_tile("tile", s.tile);
    tiles.json_open_array("items");
    for (const auto &entry : s.contents)
    {
        const CrawlHashTable &e = entry.get_table();
        const string kind = e["kind"].get_string();
        const string label = _box_entry_label(e);
        tiles.json_open_object();
        tiles.json_write_string("k", kind);
        tiles.json_write_string("name", label);
        bool got = true;
        if (kind == "item")
        {
            const item_def &it = e["item"].get_item();
            _write_tile("tile", tileidx_item(it));
            tiles.json_write_int("r", _rarity(it));
            auto w = waiting.find(label);
            if (w != waiting.end())
            {
                got = false;
                waiting.erase(w);
            }
        }
        tiles.json_write_bool("got", got);
        tiles.json_close_object();
    }
    tiles.json_close_array();
    tiles.json_close_object();
}

static void _feature_event(const coord_def &p, int before, int after,
                           const coord_def &origin)
{
    const dungeon_feature_type was = static_cast<dungeon_feature_type>(before);
    const dungeon_feature_type now = static_cast<dungeon_feature_type>(after);
    const char *kind = "terrain";
    if (feat_is_trap(now))
        kind = "trap";
    else if (feat_is_door(now) || feat_is_door(was))
        kind = "door";
    else if (feat_is_solid(was) && !feat_is_solid(now))
        kind = "breach";
    tiles.json_open_object();
    tiles.json_write_string("t", "feat");
    tiles.json_write_string("k", kind);
    tiles.json_write_int("x", p.x - origin.x);
    tiles.json_write_int("y", p.y - origin.y);
    tiles.json_write_string("name", feature_description_at(p, false, DESC_A));
    tiles.json_close_object();
}

void dce_ui_write_events(const coord_def &origin)
{
    if (!you.on_current_level || you.species == SP_UNKNOWN || !in_bounds(you.pos()))
        return;

    // A new game or a different level: start over without events.
    const int64_t game = (int64_t) you.birth_time;
    const level_id here = level_id::current();
    if (game != _game_id)
    {
        _game_id = game;
        _boxes.clear();
        _boxes_ready = false;
        _bosses_seen.clear();
        _safe_maps.clear();
        _events_level = level_id();
    }
    const bool fresh = here != _events_level;
    if (fresh)
    {
        _events_level = here;
        _mons.clear();
        _feats.clear();
    }

    bool open = false;
    auto begin = [&]()
    {
        if (!open)
        {
            tiles.json_open_array("ra_events");
            open = true;
        }
    };

    // Creatures: health changes and deaths of those in view.
    map<mid_t, seen_mon> now;
    for (monster_iterator mi; mi; ++mi)
    {
        if (!you.can_see(**mi) || mi->is_firewood())
            continue;
        now[mi->mid] = { mi->hit_points, mi->pos(), mi->name(DESC_THE) };
        auto old = _mons.find(mi->mid);
        if (!fresh && old != _mons.end() && old->second.hp != mi->hit_points)
        {
            begin();
            tiles.json_open_object();
            tiles.json_write_string("t", mi->hit_points < old->second.hp ? "dmg" : "heal");
            tiles.json_write_int("n", abs(old->second.hp - mi->hit_points));
            tiles.json_write_int("x", mi->pos().x - origin.x);
            tiles.json_write_int("y", mi->pos().y - origin.y);
            tiles.json_write_int("hostile", mi->attitude == ATT_HOSTILE);
            tiles.json_close_object();
        }
        const int rank = dce_boss_rank(**mi);
        if (rank && !_bosses_seen.count(mi->mid))
        {
            _bosses_seen.insert(mi->mid);
            begin();
            const monster_info inf(*mi);
            tiles.json_open_object();
            tiles.json_write_string("t", "boss");
            tiles.json_write_int("mid", (int) mi->mid);
            tiles.json_write_string("name", mi->full_name(DESC_PLAIN));
            tiles.json_write_string("rank", dce_boss_rank_name(rank));
            tiles.json_write_int("x", mi->pos().x - origin.x);
            tiles.json_write_int("y", mi->pos().y - origin.y);
            tiles.json_write_int("threat", inf.threat);
            tiles.json_close_object();
        }
    }
    if (!fresh)
    {
        for (const auto &entry : _mons)
        {
            if (now.count(entry.first))
                continue;
            const monster *m = monster_by_mid(entry.first);
            if (m && m->alive())
                continue; // left view
            begin();
            tiles.json_open_object();
            tiles.json_write_string("t", "die");
            tiles.json_write_int("x", entry.second.pos.x - origin.x);
            tiles.json_write_int("y", entry.second.pos.y - origin.y);
            tiles.json_write_string("name", entry.second.name);
            tiles.json_close_object();
        }
    }
    _mons.swap(now);

    // Terrain in view that changed while in view (traps sprung or found,
    // doors, broken walls, floods).
    map<int, int> feats;
    for (radius_iterator ri(you.pos(), LOS_DEFAULT); ri; ++ri)
    {
        if (!you.see_cell(*ri))
            continue;
        const int code = _code(*ri);
        const int f = env.grid(*ri);
        feats[code] = f;
        auto old = _feats.find(code);
        if (!fresh && old != _feats.end() && old->second != f)
        {
            begin();
            _feature_event(*ri, old->second, f, origin);
        }
    }
    _feats.swap(feats);

    // Cells a creature is winding up to strike (dce-creature.cc): the whole
    // current set whenever it changes, an empty set clearing the marks.
    const vector<coord_def> warn = dce_creature_telegraphs();
    if (warn != _warned || fresh && !warn.empty())
    {
        begin();
        tiles.json_open_object();
        tiles.json_write_string("t", "warn");
        tiles.json_open_array("cells");
        for (const coord_def &c : warn)
        {
            tiles.json_open_array();
            tiles.json_write_int(c.x - origin.x);
            tiles.json_write_int(c.y - origin.y);
            tiles.json_close_array();
        }
        tiles.json_close_array();
        tiles.json_close_object();
        _warned = warn;
    }

    // Reward boxes opened since the last update.
    if (_boxes_ready && you.hp > 0)
    {
        for (const box_snap &s : _boxes)
        {
            const item_def *it = _find_box(s);
            if (it && !_box_opened(*it))
                continue;
            // Gone from the pack unopened (dropped, not emptied): no reveal.
            if (!it && _box_dropped(s))
                continue;
            begin();
            _write_box_event(s, it);
        }
    }
    _boxes = _snapshot_boxes(_boxes);
    _boxes_ready = true;

    if (open)
        tiles.json_close_array();
}

// ---------------------------------------------------------------------------
// Descriptions on request
// ---------------------------------------------------------------------------

void dce_ui_send_item_desc(const item_def &item, int slot, int floor_index)
{
    tiles.json_open_object();
    tiles.json_write_string("msg", "ra_desc");
    tiles.json_write_string("kind", "item");
    if (slot >= 0)
        tiles.json_write_int("slot", slot);
    if (floor_index >= 0)
        tiles.json_write_int("floor", floor_index);
    tiles.json_write_string("name", item.name(DESC_A));
    _write_tile("tile", tileidx_item(item));
    tiles.json_write_int("r", _rarity(item));
    tiles.json_write_int("eq", (int) get_item_slot(item));
    tiles.json_write_string("desc", get_item_description(item));
    tiles.json_write_string("extra", dce_item_description(item));

    auto numbers = [](const char *name, const vector<pair<string, int>> &v)
    {
        tiles.json_open_array(name);
        for (const auto &n : v)
        {
            tiles.json_open_array();
            tiles.json_write_string(n.first);
            tiles.json_write_int(n.second);
            tiles.json_close_array();
        }
        tiles.json_close_array();
    };
    numbers("stats", _item_numbers(item));
    const item_def *worn = slot >= 0 && you.equipment.find_equipped_slot(item) != SLOT_UNUSED
                           ? nullptr : _worn_counterpart(item);
    if (worn)
    {
        tiles.json_write_string("vs", worn->name(DESC_A));
        numbers("vs_stats", _item_numbers(*worn));
    }

    tiles.json_open_array("restrict");
    if (is_useless_item(item, true))
        tiles.json_write_string("Of no use to you right now.");
    const string nodrop = dsys_cannot_drop_reason(item);
    if (!nodrop.empty())
        tiles.json_write_string(nodrop);
    if (is_weapon(item) && you.hands_reqd(item) == HANDS_TWO)
        tiles.json_write_string("Needs both hands.");
    tiles.json_close_array();
    tiles.json_close_object();
    tiles.finish_message();
}

void dce_ui_send_cell_desc(const coord_def &origin, const coord_def &pos)
{
    tiles.json_open_object();
    tiles.json_write_string("msg", "ra_desc");
    tiles.json_write_string("kind", "cell");
    tiles.json_write_int("x", pos.x - origin.x);
    tiles.json_write_int("y", pos.y - origin.y);
    if (!in_bounds(pos) || !env.map_knowledge(pos).seen())
    {
        tiles.json_write_bool("unknown", true);
        tiles.json_close_object();
        tiles.finish_message();
        return;
    }
    tiles.json_write_string("feat", feature_description_at(pos, false, DESC_A));
    tiles.json_write_bool("visible", you.see_cell(pos));
    tiles.json_write_int("dist", grid_distance(you.pos(), pos));

    const monster_info *mi = you.see_cell(pos) ? env.map_knowledge(pos).monsterinfo()
                                              : nullptr;
    if (mi)
    {
        const monster *mon = monster_at(pos);
        const bool real = mon && you.can_see(*mon);
        tiles.json_open_object("mon");
        tiles.json_write_string("name", mi->full_name(DESC_A));
        tiles.json_write_int("att", mi->attitude);
        tiles.json_write_int("hd", mi->hd);
        tiles.json_write_int("threat", mi->threat);
        tiles.json_write_int("dam", mi->dam);
        tiles.json_write_string("health", mi->damage_desc());
        tiles.json_write_string("maxhp", mi->get_max_hp_desc());
        tiles.json_write_string("speed", mi->speed_description());
        tiles.json_open_array("attrs");
        for (const string &a : mi->attributes())
            tiles.json_write_string(a);
        tiles.json_close_array();
        if (real)
        {
            tiles.json_write_bool("companion", dce_is_companion(*mon));
            tiles.json_write_bool("candidate", dce_companion_candidate(*mon));
            const int rank = dce_boss_rank(*mon);
            if (rank)
                tiles.json_write_string("boss", dce_boss_rank_name(rank));
            if (dce_use_based_skills())
            {
                // Social state: stance, what the crawler has learnt, and
                // what could be said (dce-social.cc).
                monster &m = *const_cast<monster *>(mon);
                const int att = dce_attitude(m);
                tiles.json_write_int("stance", att);
                tiles.json_open_array("known");
                for (const auto &l : dce_inspect_lines(m))
                {
                    tiles.json_open_array();
                    tiles.json_write_string(l.first);
                    tiles.json_write_string(l.second);
                    tiles.json_close_array();
                }
                tiles.json_close_array();
                const auto opts = dce_talk_option_lines(m);
                tiles.json_write_bool("talk", !opts.empty());
                tiles.json_open_array("talkopts");
                for (const auto &o : opts)
                {
                    tiles.json_open_array();
                    tiles.json_write_string(o.first);
                    tiles.json_write_string(o.second);
                    tiles.json_close_array();
                }
                tiles.json_close_array();
            }
        }
        describe_info inf;
        bool has_stat_desc = false;
        get_monster_db_desc(*mi, inf, has_stat_desc);
        tiles.json_write_string("desc", inf.body.str() + inf.footer);
        tiles.json_close_object();
    }

    // Items the crawler remembers there.
    tiles.json_open_array("items");
    if (you.see_cell(pos))
    {
        for (stack_iterator si(pos, true); si; ++si)
        {
            tiles.json_open_object();
            tiles.json_write_string("name", si->name(DESC_A));
            _write_tile("tile", tileidx_item(*si));
            tiles.json_close_object();
        }
    }
    tiles.json_close_array();
    tiles.json_close_object();
    tiles.finish_message();
}

#endif // USE_TILE_WEB
