/**
 * @file
 * @brief The System: the dungeon's controlling intelligence, responding to
 *        what crawlers actually do.
 *
 * Achievements are earned through play, each claimed once (per instance) and
 * recorded in the save. Some pay a reward box, whose grade and category say
 * what kind of deed it was; others acknowledge, inform or open opportunities.
 * Kills are attributed to their real cause: the crawler's weapon, fists,
 * gun, spell or device, a trap the crawler set, scenery the crawler used, or
 * a companion. The System's challenge pits offer escalating optional fights.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "act-iter.h"
#include "attitude-change.h"
#include "branch.h"
#include "coordit.h"
#include "dungeon.h"
#include "english.h"
#include "env.h"
#include "item-prop.h"
#include "items.h"
#include "mapdef.h"
#include "mapmark.h"
#include "message.h"
#include "mgen-data.h"
#include "mon-behv.h"
#include "mon-death.h"
#include "mon-pick.h"
#include "mon-place.h"
#include "mon-util.h"
#include "monster.h"
#include "nearby-danger.h"
#include "notes.h"
#include "player.h"
#include "prompt.h"
#include "random.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "view.h"

#define ACH_KEY        "dsys_achievements"   // hash: id -> turn earned
#define ACH_ORDER_KEY  "dsys_ach_order"      // vector of ids, in order
#define REGIONS_KEY    "dsys_regions_found"
#define RESCUES_KEY    "dsys_rescues"
#define ARRIVAL_KEY    "dsys_pending_arrival"
#define FLOORS_KEY     "dsys_floors_seen"
#define KILLTURN_KEY   "dsys_kill_turn"
#define KILLCOUNT_KEY  "dsys_kill_count"
#define ACTION_KEY     "dsys_action"
#define ACTION_TURN    "dsys_action_turn"
#define CAUSE_KEY      "dsys_cause"
#define CAUSE_TURN     "dsys_cause_turn"
#define BETRAYED_KEY   "dsys_settlement_betrayed"
#define GREETED_KEY    "dsys_greeted"
#define ARENA_WAVE     "dsys_arena_wave"      // level prop: waves survived
#define ARENA_ACTIVE   "dsys_arena_active"    // level prop: wave in progress
#define ARENA_MON      "dsys_arena_mon"       // monster prop

static const int ARENA_MAX_WAVES = 4;

// ---------------------------------------------------------------------------
// The System's voice
// ---------------------------------------------------------------------------

void dsys_say(const string &line)
{
    mprf(MSGCH_GOD, "<magenta>System:</magenta> <lightmagenta>%s</lightmagenta>",
         line.c_str());
}

static void _say_one(const vector<const char *> &lines)
{
    dsys_say(lines[random2(lines.size())]);
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

struct achievement_def
{
    const char *id;
    const char *title;
    const char *text;     // what you did, in the System's words
    int grade;            // box grade, or -1: acknowledgement only
    const char *category; // box category ("" = decided by how it was done)
};

static const vector<achievement_def> achievements =
{
    // Introductory deeds
    { "first_blood", "First Blood",
      "Your first kill. You're a crawler now, not a tourist. Have some "
      "basics on the house.", BOX_BRONZE, "Adventurer" },
    { "descent", "Way Down",
      "You found a stairwell to the next floor. Pack properly before you "
      "use it.", BOX_BRONZE, "Adventurer:explore" },
    { "district", "New Territory",
      "A district with its own residents, its own boss and its own rules. "
      "Learn them.", -1, "" },
    { "safe_room", "Sanctuary",
      "A safe room. Nothing hurts you in here and you hurt nothing. Open "
      "your boxes, mind your kit, then go back out.", -1, "" },
    { "boss_seen", "Local Management",
      "You've met a boss. Bosses run districts. Districts with dead bosses "
      "stop receiving new residents.", -1, "" },
    { "floor", "Floor Transition",
      "A new floor. Everything here was built to be worse than the last "
      "one.", -1, "" },

    // Combat
    { "punching_up", "Punching Up",
      "You beat something far stronger than you, and did it yourself.",
      BOX_GOLD, "" },
    { "unique_kill", "Named and Shamed",
      "That one had a name. Now it has a headstone. Possibly.",
      BOX_SILVER, "" },
    { "collateral", "Collateral",
      "Three or more kills in a single moment. Efficient. Alarming.",
      BOX_SILVER, "" },
    { "trap_kill", "Engineered Casualty",
      "Something walked into a trap you set and died of it. Planning "
      "beats panic.", BOX_BRONZE, "Engineering" },
    { "physics", "Physics Is a Weapon",
      "Something died because you used the scenery or your own momentum "
      "against it.", BOX_BRONZE, "Ingenuity" },
    { "pack_leader", "Pack Leader",
      "Your companion made its first kill. It's learning from you. "
      "Worrying.", -1, "" },

    // Bosses (grade from rank)
    { "boss_neighborhood", "Neighborhood Boss Defeated",
      "A neighborhood is under new management: none. Its residents will "
      "dwindle now.", BOX_BRONZE, "Boss" },
    { "boss_borough", "Borough Boss Defeated",
      "A borough boss is down. Every district on this floor heard that.",
      BOX_SILVER, "Boss" },
    { "boss_city", "City Boss Defeated",
      "A city boss. The crowd is on its feet.", BOX_GOLD, "Boss" },
    { "boss_province", "Province Boss Defeated",
      "A province boss. We'll be replaying this one.", BOX_PLATINUM, "Boss" },
    { "boss_country", "Country Boss Defeated",
      "A country boss. Nobody had money on this.", BOX_LEGENDARY, "Boss" },

    // Crafting, companions, development
    { "first_craft", "Made It Yourself",
      "Your first crafted item. The dungeon is full of parts if you look.",
      -1, "" },
    { "artisan", "Artisan",
      "Five things made with your own hands.", BOX_SILVER, "Crafting" },
    { "master_upgrade", "Master Upgrade",
      "Equipment pushed to +5 at a workbench. That's craft, not luck.",
      BOX_SILVER, "Crafting" },
    { "bonded", "Not Alone",
      "A creature of this dungeon chose to follow you.", BOX_BRONZE,
      "Companion" },
    { "companion_veteran", "Veteran Companion",
      "Your companion reached level 5. It's earned a name in the "
      "broadcast.", BOX_SILVER, "Companion" },
    { "guild", "Registered",
      "You're on the guild's books. Choose carefully; they don't do "
      "refunds.", -1, "" },

    // Challenges
    { "challenge", "Contender",
      "You survived a System challenge.", -1, "" },
    { "challenge_champion", "Pit Champion",
      "You took every wave a challenge pit had to offer.", -1, "" },

    // Places and people
    { "region", "Off the Beaten Path",
      "A place in the dungeon with its own story.", -1, "" },
    { "rune", "Key Holder",
      "You hold a rune. Something deep below has noticed.", BOX_GOLD,
      "Quest" },
    { "rescue", "Not Today",
      "You freed a captive crawler. They'll remember that.", BOX_BRONZE,
      "Quest" },
    { "rescue_3", "Collector of Strays",
      "Three captives freed. You're building something down here.",
      BOX_SILVER, "Companion" },
    { "neighbour", "Neighbourhood Watch",
      "The raiders' leader is dead and the settlement still stands.",
      BOX_SILVER, "Quest" },
    { "betrayal", "Burned Bridges",
      "You attacked people who trusted you. They won't forget.", -1, "" },
    { "contract", "Bonded Courier",
      "A sealed contract delivered across districts. Merchants talk; more "
      "work will come your way.", BOX_BRONZE, "Adventurer" },
    { "trade_skill", "Learned the Hard Way",
      "Five levels of a practical skill, learned in the dungeon by doing. "
      "Our sponsors love a self-starter.", BOX_BRONZE, "Skill" },
    { "smooth_talker", "Smooth Talker",
      "Five levels of a social skill. Monsters are people too, legally "
      "speaking, in some jurisdictions.", BOX_BRONZE, "Skill" },
    { "shopper", "Consumer Confidence",
      "You bought something. The economy of the damned thanks you.", -1, "" },
    { "new_branch", "New Neighbourhood",
      "Somewhere new. It's worse. It's always worse.", -1, "" },
    { "worship", "Spiritual Shopping",
      "You signed up with a god. We're not jealous. We're the System.", -1, "" },
    // Practical and social deeds
    { "disarm", "Defused",
      "You took apart somebody else's trap with your bare hands and lived. "
      "Engineering, the old-fashioned way.", BOX_BRONZE, "Engineering" },
    { "repair", "Have You Tried Fixing It",
      "You repaired broken dungeon equipment. Facilities management is "
      "weeping with gratitude. Or that's a leak.", -1, "" },
    { "bypass", "Unauthorized Access",
      "You talked a machine into opening without the paperwork. Security "
      "would like a word. Security is a lock.", BOX_BRONZE, "Engineering" },
    { "talked_down", "Use Your Words",
      "A hostile encounter ended without a body. Our viewers are confused "
      "but intrigued.", BOX_BRONZE, "Adventurer" },
    { "surrender", "Yield",
      "Something with a weapon chose you over a fight. You're a brand now.",
      -1, "" },
    { "toll", "Cost of Doing Business",
      "You paid a toll to a monster. Civilization is back, and it's "
      "invoicing you.", -1, "" },
    { "recruited", "Hiring Manager",
      "You talked somebody into following you around the dungeon. "
      "Benefits not included.", -1, "" },
    { "first_aid", "Bedside Manner",
      "You patched up someone who wasn't you. Very off-brand for a death "
      "game.", -1, "" },
};

static const achievement_def *_find_ach(const string &id)
{
    for (const auto &a : achievements)
        if (id == a.id)
            return &a;
    return nullptr;
}

static bool _has_ach(const string &key)
{
    return you.props.exists(ACH_KEY)
           && you.props[ACH_KEY].get_table().exists(key);
}

static bool _system_active()
{
    return !(crawl_state.game_is_arena() || crawl_state.game_is_sprint()
             || crawl_state.game_is_tutorial() || !crawl_state.need_save
             || crawl_state.generating_level || !in_bounds(you.pos()));
}

static string _title(const achievement_def &a, const string &instance)
{
    return instance.empty() ? string(a.title)
                            : make_stringf("%s: %s", a.title, instance.c_str());
}

/**
 * Award an achievement once per instance. @p category overrides the box
 * category for deeds whose reward depends on how they were done.
 */
static bool _award(const string &id, const string &instance = "",
                   const string &category = "")
{
    if (!_system_active())
        return false;
    const achievement_def *a = _find_ach(id);
    if (!a)
        return false;
    const string key = instance.empty() ? id : id + ":" + instance;
    if (_has_ach(key))
        return false;

    you.props[ACH_KEY].get_table()[key] = you.num_turns;
    if (!you.props.exists(ACH_ORDER_KEY))
        you.props[ACH_ORDER_KEY].new_vector(SV_STR);
    you.props[ACH_ORDER_KEY].get_vector().push_back(key);

    const string title = _title(*a, instance);
    mprf(MSGCH_GOD, "<yellow>*** ACHIEVEMENT: %s ***</yellow>", title.c_str());
    dsys_say(a->text);
    take_note(Note(NOTE_MESSAGE, 0, 0, "Achievement: " + title));

    if (a->grade >= 0)
    {
        const string cat = !category.empty() ? category
                           : *a->category ? string(a->category)
                                          : string("Adventurer");
        dsys_give_box(a->grade, cat, title);
    }
    // Make sure the player sees it, without a --more-- (phones).
    flush_prev_message();
    return true;
}

bool dsys_award(const string &id, const string &instance)
{
    return _award(id, instance);
}

void dsys_skill_milestone(const string &skill, int level)
{
    if (level != 5)
        return;
    static const set<string> social = { "Conversation", "Negotiation",
                                        "Deception", "Intimidation",
                                        "Animal Handling" };
    _award(social.count(skill) ? "smooth_talker" : "trade_skill", skill);
}

int dsys_achievement_count()
{
    return you.props.exists(ACH_ORDER_KEY)
           ? you.props[ACH_ORDER_KEY].get_vector().size() : 0;
}

vector<pair<string, string>> dsys_achievement_list()
{
    vector<pair<string, string>> out;
    if (!you.props.exists(ACH_ORDER_KEY))
        return out;
    for (const auto &v : you.props[ACH_ORDER_KEY].get_vector())
    {
        const string key = v.get_string();
        const auto colon = key.find(':');
        const achievement_def *a = _find_ach(key.substr(0, colon));
        if (!a)
            continue;
        out.emplace_back(_title(*a, colon == string::npos
                                    ? "" : key.substr(colon + 1)),
                         a->text);
    }
    return out;
}

string dsys_achievement_summary()
{
    if (!dsys_achievement_count())
        return "No achievements yet. The System is waiting.";
    string out;
    for (const auto &p : dsys_achievement_list())
        out += "  " + p.first + "\n";
    return out;
}

// ---------------------------------------------------------------------------
// Attribution
// ---------------------------------------------------------------------------

static string _recent_cause(const monster &mons);
string dsys_last_cause(const monster &mons)
{
    return _recent_cause(mons);
}

/// A social action on a creature: the System notices firsts and clever ones.
void dsys_social_attempt(monster &mons, const string &skill, bool ok)
{
    UNUSED(mons);
    if (!ok)
        return;
    const string k = "dsys_social_first_" + skill;
    if (!you.props.exists(k))
    {
        you.props[k] = true;
        dsys_say(make_stringf("First successful %s. Noted, catalogued and "
                              "sold to a focus group.",
                              lowercase_string(dce_pskill_name(skill)).c_str()));
    }
}

/// A hostile encounter resolved by talking, paying, scaring or surrender.
void dsys_social_success(monster &mons, const string &how)
{
    if (how == "surrender")
        _award("surrender");
    else if (how == "toll")
        _award("toll");
    if (mons.attitude == ATT_HOSTILE || mons.props.exists("dce_wary")
        || how == "surrender")
    {
        _award("talked_down");
    }
}

void dsys_note_action(const string &how)
{
    you.props[ACTION_KEY] = how;
    you.props[ACTION_TURN] = you.num_turns;
}

void dsys_note_cause(monster &mons, const string &cause)
{
    mons.props[CAUSE_KEY] = cause;
    mons.props[CAUSE_TURN] = you.num_turns;
}

void dsys_knocked_back(const actor &victim)
{
    if (victim.is_monster())
        dsys_note_cause(*const_cast<actor &>(victim).as_monster(), "knockback");
}

/// The crawler-made cause of a monster's recent harm, if any.
static string _recent_cause(const monster &mons)
{
    if (!mons.props.exists(CAUSE_KEY)
        || mons.props[CAUSE_TURN].get_int() < you.num_turns - 3)
    {
        return "";
    }
    return mons.props[CAUSE_KEY].get_string();
}

static string _recent_action()
{
    if (!you.props.exists(ACTION_KEY)
        || you.props[ACTION_TURN].get_int() < you.num_turns - 1)
    {
        return "";
    }
    return you.props[ACTION_KEY].get_string();
}

/**
 * Called early in monster_die: a death the crawler deliberately caused
 * through a trap, knockback or the environment counts as the crawler's.
 */
void dsys_attribute_killer(monster &mons, killer_type &killer)
{
    if (YOU_KILL(killer) || killer == KILL_RESET || killer == KILL_BANISHED
        || killer == KILL_TIMEOUT || killer == KILL_UNSUMMONED
        || killer == KILL_RESET_KEEP_ITEMS || crawl_state.game_is_arena())
    {
        return;
    }
    const string cause = _recent_cause(mons);
    if (cause == "trap" || cause == "knockback" || cause == "environment"
        || cause == "cloud")
    {
        killer = KILL_YOU_MISSILE;
    }
}

/// How the crawler (or their side) killed something.
static string _kill_method(const monster &mons, killer_type killer,
                           bool pet_kill)
{
    const string cause = _recent_cause(mons);
    if (cause == "trap")
        return "trap";
    if (cause == "knockback" || cause == "environment" || cause == "cloud")
        return "ingenuity";
    if (pet_kill)
        return "companion";
    string act = _recent_action();
    if (act.empty())
        act = killer == KILL_YOU ? "melee" : "ranged";
    if (act == "melee" && (!you.weapon() || !is_melee_weapon(*you.weapon())))
        act = "unarmed";
    return act;
}

static string _combat_category(const string &method)
{
    if (method == "unarmed")   return "Unarmed";
    if (method == "ranged")    return "Ranged Weapon";
    if (method == "magic")     return "Magic";
    if (method == "device")    return "Engineering";
    if (method == "trap")      return "Engineering";
    if (method == "ingenuity") return "Ingenuity";
    if (method == "companion") return "Companion";
    return "Weapon";
}

// ---------------------------------------------------------------------------
// Kills
// ---------------------------------------------------------------------------

static bool _settlement_alive_here()
{
    if (env.properties.exists(BETRAYED_KEY))
        return false;
    for (monster_iterator mi; mi; ++mi)
        if (mi->type == MONS_SETTLER && mi->alive() && mi->attitude != ATT_HOSTILE)
            return true;
    return false;
}

static void _boss_killed(monster &mons, bool by_you)
{
    const int rank = dce_boss_rank(mons);
    if (!rank)
        return;
    dce_boss_died(mons);
    if (!by_you)
        return;
    static const char *ids[] =
    {
        "", "boss_neighborhood", "boss_borough", "boss_city",
        "boss_province", "boss_country",
    };
    if (rank < (int)ARRAYSZ(ids))
        _award(ids[rank], mons.full_name(DESC_PLAIN));
}

void dsys_monster_died(monster &mons, killer_type killer, int killer_index,
                       bool pet_kill, bool gives_xp)
{
    if (crawl_state.game_is_arena())
        return;

    const bool by_you = YOU_KILL(killer) || pet_kill;

    if (mons.type == MONS_SETTLER && YOU_KILL(killer))
        dsys_player_attacked(mons);

    _boss_killed(mons, by_you);

    if (pet_kill && !invalid_monster_index(killer_index))
    {
        monster &pet = env.mons[killer_index];
        if (pet.alive() && dce_is_companion(pet))
        {
            dce_companion_kill(pet, mons);
            _award("pack_leader");
        }
    }

    if (!by_you || !gives_xp || mons.wont_attack())
        return;

    const string method = _kill_method(mons, killer, pet_kill);

    _award("first_blood");
    dce_note_kill(method, mons);

    if (method == "trap")
        _award("trap_kill", make_stringf("Floor %d", max(1, dce_floor_here())));
    else if (method == "ingenuity")
        _award("physics");

    // Several kills in one moment (piercing shots, explosions, bursts).
    if (you.props.exists(KILLTURN_KEY)
        && you.props[KILLTURN_KEY].get_int() == you.num_turns)
    {
        you.props[KILLCOUNT_KEY] = you.props[KILLCOUNT_KEY].get_int() + 1;
        if (you.props[KILLCOUNT_KEY].get_int() >= 3)
            _award("collateral", "", _combat_category(method));
    }
    else
    {
        you.props[KILLTURN_KEY] = you.num_turns;
        you.props[KILLCOUNT_KEY] = 1;
    }

    const mon_threat_level_type threat = mons_threat_level(mons, true);
    const bool own_work = pet_kill ? false
        : mons.damage_total <= 0 || mons.damage_friendly * 2 > mons.damage_total;

    if (mons_is_unique(mons.type))
        _award("unique_kill", "", _combat_category(method));

    if (threat == MTHRT_NASTY && (own_work || method == "trap"
                                  || method == "ingenuity"))
    {
        _award("punching_up",
               make_stringf("Floor %d", max(1, dce_floor_here())),
               _combat_category(method));
    }

    if (mons.type == MONS_RAIDER_CHIEF && _settlement_alive_here())
    {
        mpr("Cheering echoes from the settlement.");
        _award("neighbour");
    }
}

// ---------------------------------------------------------------------------
// Settlements: inhabitants who remember how they were treated
// ---------------------------------------------------------------------------

void dsys_player_attacked(monster &mons)
{
    if (mons.type != MONS_SETTLER || env.properties.exists(BETRAYED_KEY))
        return;
    env.properties[BETRAYED_KEY] = true;

    vector<coord_def> homes;
    for (monster_iterator mi; mi; ++mi)
    {
        if (mi->type != MONS_SETTLER && mi->type != MONS_CAPTIVE_CRAWLER)
            continue;
        if (mi->type == MONS_CAPTIVE_CRAWLER && mi->friendly())
            continue;
        homes.push_back(mi->pos());
        mi->attitude = ATT_HOSTILE;
        mi->behaviour = BEH_SEEK;
        mi->foe = MHITYOU;
        mons_att_changed(*mi);
    }
    // Their traders shut up shop for good.
    int closed = 0;
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        if (!(env.grid(*ri) == DNGN_ENTER_SHOP))
            continue;
        for (const coord_def &h : homes)
        {
            if (grid_distance(h, *ri) <= 9)
            {
                dungeon_terrain_changed(*ri, DNGN_ABANDONED_SHOP);
                ++closed;
                break;
            }
        }
    }
    mprf(MSGCH_WARN, "The settlers turn on you!%s",
         closed ? " Shutters slam down across the market." : "");
    _award("betrayal");
}

// ---------------------------------------------------------------------------
// Rescue
// ---------------------------------------------------------------------------

static void _check_rescue()
{
    // Captives are usually behind bars: talking through them is enough.
    for (radius_iterator ai(you.pos(), 2, C_SQUARE, LOS_DEFAULT, true); ai; ++ai)
    {
        monster *m = monster_at(*ai);
        if (!m || m->type != MONS_CAPTIVE_CRAWLER || m->friendly()
            || m->attitude == ATT_HOSTILE)
        {
            continue;
        }
        if (there_are_monsters_nearby(true, true, false))
        {
            if (!m->props.exists("dsys_pleaded"))
            {
                m->props["dsys_pleaded"] = true;
                mprf(MSGCH_TALK, "%s whispers: \"Deal with them first, then get "
                     "me out of here!\"", m->name(DESC_THE).c_str());
            }
            continue;
        }

        for (adjacent_iterator bi(m->pos()); bi; ++bi)
            if (env.grid(*bi) == DNGN_GRATE)
                dungeon_terrain_changed(*bi, DNGN_FLOOR);
        mpr("You wrench the bars open.");

        // Freed, grateful, and their own person: they'll talk, trade
        // information or come along if asked.
        m->attitude = ATT_GOOD_NEUTRAL;
        m->flags |= MF_NO_REWARD;
        m->behaviour = BEH_WANDER;
        m->foe = MHITNOT;
        m->props["dce_rescued"] = true;
        mons_att_changed(m);
        dce_relationship_event(*m, "rescued", 30);
        dce_faction_event(dce_faction_of(*m), "rescue", 15,
                          make_stringf("%d", (int)m->mid));
        mprf(MSGCH_TALK, "%s says: \"I owe you. Talk to me: I know things, "
             "and I can fight if you'll have me.\"", m->name(DESC_THE).c_str());
        const int rescues = you.props[RESCUES_KEY].get_int() + 1;
        you.props[RESCUES_KEY] = rescues;
        _award("rescue", make_stringf("%d", rescues));
        if (rescues >= 3)
            _award("rescue_3");
        return;
    }
}

// ---------------------------------------------------------------------------
// District locations discovered during ordinary exploration
// ---------------------------------------------------------------------------

static void _check_region()
{
    const int idx = env.level_map_ids(you.pos());
    if (idx == INVALID_MAP_INDEX || idx < 0
        || idx >= (int)env.level_vaults.size())
    {
        return;
    }
    const map_def &map = env.level_vaults[idx]->map;
    if (!map.has_tag("crawler_region"))
        return;
    const string seen_key = make_stringf("dsys_region_%d", idx);
    if (env.properties.exists(seen_key))
        return;
    env.properties[seen_key] = true;

    const string name = map.description.empty() ? "an unnamed place"
                                                : map.description;
    mprf(MSGCH_GOD, "<cyan>Location discovered: %s</cyan>", name.c_str());
    you.props[REGIONS_KEY] = you.props[REGIONS_KEY].get_int() + 1;
    _award("region", name);
}

// ---------------------------------------------------------------------------
// Major floors
// ---------------------------------------------------------------------------

static const char *floor_briefings[] =
{
    "",
    "Floor 1. Underground, every district run by its own boss. Kill "
    "things, find safe rooms, open your boxes. The stairwell down is in "
    "the last district.",
    "Floor 2. The territories are meaner and the bosses don't sit still. "
    "Gold matters down here, and so does what you can do that others "
    "can't.",
    "Floor 3. Ruins and settlements, with people in them: factions, "
    "traders, work for hire, and a guild that will finally put your "
    "name on a race and a class, if you earn it.",
    "Floor 4. Deeper than most crawlers live to see.",
    "Floor 5. The last floor we've built so far. Make it count.",
};

static void _floor_transition()
{
    const int floor = dce_floor_here();
    if (floor <= 0)
        return;
    CrawlHashTable &seen = you.props[FLOORS_KEY].get_table();
    const string key = make_stringf("%d", floor);
    if (seen.exists(key))
        return;
    seen[key] = you.num_turns;
    if (floor > 1)
        _award("floor", make_stringf("Floor %d", floor));
    if (floor < (int)ARRAYSZ(floor_briefings))
        dsys_say(floor_briefings[floor]);
}

void dsys_new_level_arrived()
{
    you.props[ARRIVAL_KEY] = true;
}

// ---------------------------------------------------------------------------
// Challenge pits (escalating optional encounters)
// ---------------------------------------------------------------------------

static coord_def _pylon_pos()
{
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        if (env.markers.property_at(*ri, MAT_ANY, "dce_facility") == "pylon")
            return *ri;
    }
    return coord_def();
}

static int _arena_monsters_alive()
{
    int n = 0;
    for (monster_iterator mi; mi; ++mi)
        if (mi->props.exists(ARENA_MON) && !mi->wont_attack())
            ++n;
    return n;
}

static void _arena_spawn(int wave)
{
    const coord_def pylon = _pylon_pos();
    const level_id here = level_id::current();
    // Harder waves draw from deeper in the dungeon: deeper than this map's
    // place in the world, not than the Dungeon level that stores it (a
    // Floor 1 map stored at D:11 must not draw D:14's trolls).
    level_id deeper = dce_gen_place(here);
    deeper.depth = min(brdepth[deeper.branch], deeper.depth + wave);
    const int count = 2 + wave;
    int placed = 0;
    for (int i = 0; i < count * 4 && placed < count; ++i)
    {
        // The local district's own creatures first, the deeper Dungeon
        // more often as the waves rise.
        monster_type mt = x_chance_in_y(wave, 4) ? MONS_NO_MONSTER
                          : dce_district_pick(here, RANDOM_MOBILE_MONSTER);
        if (mt == MONS_NO_MONSTER || mt == RANDOM_MOBILE_MONSTER)
        {
            dce_raw_place_guard raw;
            mt = pick_monster(deeper, mons_class_is_stationary);
        }
        if (mt == MONS_NO_MONSTER || mons_class_is_stationary(mt))
            continue;
        mgen_data mg(mt);
        mg.behaviour = BEH_SEEK;
        mg.foe = MHITYOU;
        mg.flags |= MG_FORCE_BEH;
        coord_def spot;
        int seen = 0;
        for (radius_iterator ri(pylon, 6, C_SQUARE, LOS_NO_TRANS, true); ri; ++ri)
        {
            if (grid_distance(*ri, you.pos()) < 3 || actor_at(*ri)
                || !monster_habitable_grid(mt, *ri)
                || dce_safe_room_at(*ri))
            {
                continue;
            }
            if (one_chance_in(++seen))
                spot = *ri;
        }
        if (!in_bounds(spot))
            continue;
        mg.pos = spot;
        if (monster *m = place_monster(mg, true))
        {
            m->props[ARENA_MON] = true;
            ++placed;
        }
    }
    mprf(MSGCH_WARN, "%d challenger%s burst%s from the floor grates!", placed,
         placed == 1 ? "" : "s", placed == 1 ? "s" : "");
}

bool dsys_arena_interact()
{
    if (env.properties.exists(ARENA_ACTIVE))
    {
        mpr("The pylon hums: the current challenge isn't over.");
        return true;
    }
    const int done = env.properties.exists(ARENA_WAVE)
                     ? env.properties[ARENA_WAVE].get_int() : 0;
    if (done >= ARENA_MAX_WAVES)
    {
        mpr("The pylon is dark. This pit has nothing left to offer you.");
        return true;
    }
    dce_guide_topic("challenge");
    const int grade = min((int)BOX_PLATINUM, done);
    const string prompt = done
        ? make_stringf("You survived wave %d. Accept wave %d (%d challengers, "
                       "pays a %s Challenge box)? Or walk away with what you've "
                       "earned.", done, done + 1, 3 + done,
                       dsys_box_tier_name(grade))
        : make_stringf("The System offers a challenge: %d challengers, pays a "
                       "%s Challenge box. Survive and you'll be offered harder "
                       "ones for better boxes. Accept?", 3,
                       dsys_box_tier_name(grade));
    if (!yesno(prompt.c_str(), true, 'n'))
    {
        mpr(done ? "You walk away from the pylon with your winnings."
                 : "You decline. The pylon dims, patiently.");
        return true;
    }
    env.properties[ARENA_ACTIVE] = done + 1;
    _say_one({
        "Ladies and gentlemen, a volunteer!",
        "Contestant has accepted. Places, everyone.",
        "Fresh meat in the pit. Let's see what it can do.",
    });
    _arena_spawn(done + 1);
    you.turn_is_over = true;
    return true;
}

static void _arena_turn()
{
    if (!env.properties.exists(ARENA_ACTIVE) || _arena_monsters_alive())
        return;
    const int wave = env.properties[ARENA_ACTIVE].get_int();
    env.properties.erase(ARENA_ACTIVE);
    env.properties[ARENA_WAVE] = wave;
    const int grade = min((int)BOX_PLATINUM, wave - 1);
    mprf(MSGCH_GOD, "<yellow>Wave %d survived.</yellow>", wave);
    _award("challenge");
    dsys_give_box(grade, "Challenge", make_stringf("surviving challenge wave %d",
                                                   wave));
    if (wave >= ARENA_MAX_WAVES)
    {
        _award("challenge_champion");
        mpr("The pylon goes dark.");
    }
    else
    {
        mpr("The pylon glows again: walk into it to accept a harder wave, or "
            "leave with what you've earned.");
    }
}

// ---------------------------------------------------------------------------
// Other events
// ---------------------------------------------------------------------------

void dsys_milestone(const string &type, const string &milestone)
{
    if (type == "br.enter")
    {
        const string name = branches[you.where_are_you].longname;
        _award("new_branch", name);
    }
    else if (type == "rune")
        _award("rune", milestone);
    else if (type == "god.worship")
        _award("worship");
}

// Exploring a level fully, drinking or reading unknown things and mutating
// earn nothing by themselves: the System rewards deeds, not chores or
// gambling.
void dsys_done_exploring() { }
void dsys_used_unknown(object_class_type /*cls*/) { }
void dsys_mutated() { }

void dsys_bought_item()
{
    _award("shopper");
}

// ---------------------------------------------------------------------------
// Per-turn checks
// ---------------------------------------------------------------------------

void dsys_greet()
{
    if (you.props.exists(GREETED_KEY) || crawl_state.game_is_tutorial()
        || crawl_state.game_is_sprint() || crawl_state.game_is_arena())
    {
        return;
    }
    you.props[GREETED_KEY] = true;
    _say_one({
        "Welcome, crawler. You have been selected. There is no opt-out.",
        "Hello, new arrival. Please keep your limbs inside the dungeon.",
    });
    dsys_say("Do things worth watching and the System sends reward boxes. "
             "They only open inside safe rooms. Find one.");
}

/// Floor briefing and district introduction on arriving somewhere new
/// (also at the start of a game, before the first action).
void dsys_check_arrival()
{
    if (!you.props.exists(ARRIVAL_KEY) || !_system_active())
        return;
    you.props.erase(ARRIVAL_KEY);
    _floor_transition();
    dce_district_arrived();
}

void dsys_turn_update()
{
    if (crawl_state.game_is_arena() || !you.on_current_level)
        return;

    dsys_greet();
    dsys_check_arrival();

    dce_district_turn();
    dce_crawler_turn();
    dce_safe_room_turn();
    dce_companion_turn();
    dce_social_turn();
    dce_actions_turn();
    dce_equipment_changed();
    dsys_deliver_held_boxes();
    _arena_turn();
    _check_rescue();
    _check_region();
}
