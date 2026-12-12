/**
 * @file
 * @brief The System: the dungeon's controlling intelligence.
 *
 * Achievements are earned through play (not counters), each claimed once per
 * game and recorded in the save (you.props), so reloading an older save rolls
 * the claim back together with everything else and nothing can be claimed
 * twice. Rewards are physical reward boxes whose contents are rolled when the
 * box is created and stored on the box itself: cancelling the opening or
 * reloading shows the same contents.
 *
 * The System also comments, occasionally helps, occasionally doesn't, and on
 * arrival at a new level sometimes intervenes with real consequences.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "acquire.h"
#include "artefact.h"
#include "act-iter.h"
#include "attitude-change.h"
#include "branch.h"
#include "coordit.h"
#include "dungeon.h"
#include "english.h"
#include "env.h"
#include "item-name.h"
#include "item-prop.h"
#include "item-status-flag-type.h"
#include "items.h"
#include "makeitem.h"
#include "map-knowledge.h"
#include "mapdef.h"
#include "message.h"
#include "mgen-data.h"
#include "mon-death.h"
#include "mon-place.h"
#include "mon-util.h"
#include "monster.h"
#include "mutation.h"
#include "nearby-danger.h"
#include "notes.h"
#include "player.h"
#include "potion.h"
#include "random.h"
#include "religion.h"
#include "shout.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "view.h"

#define ACH_KEY        "dsys_achievements"   // hash: id -> turn earned
#define ACH_ORDER_KEY  "dsys_ach_order"      // vector of ids, in order
#define LOWHP_KEY      "dsys_low_hp"
#define EXPLORED_KEY   "dsys_levels_explored"
#define REGIONS_KEY    "dsys_regions_found"
#define RESCUES_KEY    "dsys_rescues"
#define ARRIVAL_KEY    "dsys_pending_arrival"
#define LAST_INTERVENE "dsys_last_intervention"
#define KILLTURN_KEY   "dsys_kill_turn"
#define KILLCOUNT_KEY  "dsys_kill_count"
#define KNOCKED_KEY    "dsys_knocked_turn"
#define BOX_ITEMS_KEY  "box_items"
#define BOX_REASON_KEY "box_reason"
#define BETRAYED_KEY   "dsys_settlement_betrayed"
#define EXPLORED_LEVEL_KEY "dsys_explored"
#define GREETED_KEY    "dsys_greeted"

// ---------------------------------------------------------------------------
// The System's voice
// ---------------------------------------------------------------------------

static void _say(const string &line)
{
    mprf(MSGCH_GOD, "<magenta>System:</magenta> <lightmagenta>%s</lightmagenta>",
         line.c_str());
}

static void _say_one(const vector<const char *> &lines)
{
    _say(lines[random2(lines.size())]);
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

struct achievement_def
{
    const char *id;
    const char *title;
    const char *text;   // what you did, in the System's words
    int tier;           // reward box tier, or -1 for no box
};

static const vector<achievement_def> achievements =
{
    { "first_blood", "First Blood, Last Dignity",
      "You killed something. The bar was on the floor and you cleared it.",
      BOX_CARDBOARD },
    { "firearm_kill", "Trigger Discipline",
      "A kill with a firearm. The dungeon has heard you. All of it.",
      BOX_CARDBOARD },
    { "punching_up", "Punching Up",
      "You killed something that should have killed you, and did most of the work yourself.",
      BOX_GILDED },
    { "unique_kill", "Named and Shamed",
      "That one had a name. Now it has a headstone. Possibly.",
      BOX_STEEL },
    { "by_a_thread", "By a Thread",
      "Killing blow on a real threat while barely alive. The audience screamed.",
      BOX_STEEL },
    { "physics", "Physics Is a Weapon",
      "Something died because you shoved it into the scenery. Ingenuity noted.",
      BOX_STEEL },
    { "collateral", "Collateral",
      "Three or more kills in a single moment. Efficient. Alarming.",
      BOX_STEEL },
    { "close_call", "Still Breathing",
      "Nearly dead, then fully recovered. We had the obituary half written.",
      BOX_STEEL },
    { "explored_1", "Cartographer's Itch",
      "You explored an entire floor. Every corner. Even the boring ones.",
      BOX_CARDBOARD },
    { "explored_5", "Completionist Tendencies",
      "Five floors explored end to end. Seek help. Or don't; we enjoy it.",
      BOX_STEEL },
    { "region_1", "Off the Beaten Path",
      "You found a place in the dungeon with its own story.",
      BOX_CARDBOARD },
    { "region_5", "Tourist",
      "Five distinct regions discovered. Postcards are not available.",
      BOX_STEEL },
    { "rune", "Key Holder",
      "You hold a rune. Something deep below has noticed.",
      BOX_GILDED },
    { "potion_gamble", "Bold Beverage Choices",
      "You drank an unidentified liquid found on a dungeon floor.",
      BOX_CARDBOARD },
    { "scroll_gamble", "Reading Is Fundamental",
      "You read unknown words aloud in a hostile magical labyrinth.",
      BOX_CARDBOARD },
    { "mutated", "Exposure Therapy",
      "Your body changed. Your terms and conditions did not.",
      BOX_CARDBOARD },
    { "shopper", "Consumer Confidence",
      "You bought something. The economy of the damned thanks you.",
      BOX_CARDBOARD },
    { "rescue", "Not Today",
      "You freed a captive crawler. They'll remember that.",
      BOX_STEEL },
    { "rescue_3", "Collector of Strays",
      "Three captives freed. You're building something down here.",
      BOX_GILDED },
    { "neighbour", "Neighbourhood Watch",
      "The raiders' leader is dead and the settlement still stands.",
      BOX_GILDED },
    { "betrayal", "Burned Bridges",
      "You attacked people who trusted you. Ratings are up. Morals are down.",
      BOX_CARDBOARD },
    { "new_branch", "New Neighbourhood",
      "Somewhere new. It's worse. It's always worse.",
      BOX_CARDBOARD },
    { "worship", "Spiritual Shopping",
      "You signed up with a god. We're not jealous. We're the System.",
      -1 },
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

/**
 * Award an achievement once. @p instance distinguishes repeatable families
 * (e.g. one per branch); the claim key is id or id:instance.
 */
static bool _award(const string &id, const string &instance = "")
{
    if (crawl_state.game_is_arena() || crawl_state.game_is_sprint()
        || crawl_state.game_is_tutorial() || !crawl_state.need_save
        || crawl_state.generating_level || !in_bounds(you.pos()))
    {
        return false;
    }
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

    const string title = instance.empty()
        ? string(a->title) : make_stringf("%s: %s", a->title, instance.c_str());
    mprf(MSGCH_GOD, "<yellow>*** ACHIEVEMENT: %s ***</yellow>", title.c_str());
    _say(a->text);
    take_note(Note(NOTE_MESSAGE, 0, 0, "Achievement: " + title));

    if (a->tier >= 0)
        dsys_give_box(a->tier, title);
    // Make sure the player sees it, without a --more-- (phones).
    flush_prev_message();
    return true;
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
        out.emplace_back(colon == string::npos ? string(a->title)
                             : make_stringf("%s: %s", a->title,
                                            key.substr(colon + 1).c_str()),
                         a->text);
    }
    return out;
}

string dsys_achievement_summary()
{
    if (!dsys_achievement_count())
        return "No achievements yet. The System is waiting.";
    string out;
    for (const auto &v : you.props[ACH_ORDER_KEY].get_vector())
    {
        const string key = v.get_string();
        const string id = key.substr(0, key.find(':'));
        const achievement_def *a = _find_ach(id);
        if (!a)
            continue;
        const auto colon = key.find(':');
        out += make_stringf("  %s%s\n", a->title,
                            colon == string::npos ? ""
                                : (": " + key.substr(colon + 1)).c_str());
    }
    return out;
}

// ---------------------------------------------------------------------------
// Reward boxes
// ---------------------------------------------------------------------------

const char *dsys_box_tier_name(int tier)
{
    switch (tier)
    {
    case BOX_CARDBOARD: return "cardboard";
    case BOX_STEEL:     return "steel";
    case BOX_GILDED:    return "gilded";
    case BOX_PRISMATIC: return "prismatic";
    default:            return "dented";
    }
}

/// Generate an ordinary item and keep a copy of its definition only.
static item_def _rolled_item(object_class_type cls, int sub, int level,
                             int quantity = 0)
{
    item_def copy;
    const int idx = items(false, cls, sub, level);
    if (idx == NON_ITEM)
        return copy;
    copy = env.item[idx];
    // A named artefact stays marked as existing while it sits in the box;
    // the choice menu puts unchosen ones back into circulation.
    destroy_item(idx, !is_unrandom_artefact(copy));
    copy.flags |= ISFLAG_IDENTIFIED;
    if (quantity > 0)
        copy.quantity = quantity;
    copy.pos.reset();
    copy.link = NON_ITEM;
    return copy;
}

static item_def _rolled_acquirement(object_class_type cls)
{
    item_def it = acquirement_item_def(cls);
    it.pos.reset();
    it.link = NON_ITEM;
    return it;
}

static item_def _box_consumable()
{
    if (coinflip())
    {
        const potion_type p = random_choose_weighted(
            8, POT_HEAL_WOUNDS, 6, POT_CURING, 4, POT_HASTE, 4, POT_MIGHT,
            3, POT_MAGIC, 3, POT_RESISTANCE, 2, POT_BRILLIANCE,
            1, POT_EXPERIENCE);
        return _rolled_item(OBJ_POTIONS, p, ISPEC_GOOD_ITEM,
                            p == POT_EXPERIENCE ? 1 : 1 + random2(3));
    }
    const scroll_type s = random_choose_weighted(
        7, SCR_TELEPORTATION, 6, SCR_BLINKING, 5, SCR_ENCHANT_ARMOUR,
        4, SCR_ENCHANT_WEAPON, 3, SCR_REVELATION, 3, SCR_FOG, 2, SCR_FEAR,
        1, SCR_ACQUIREMENT);
    return _rolled_item(OBJ_SCROLLS, s, ISPEC_GOOD_ITEM,
                        s == SCR_ACQUIREMENT ? 1 : 1 + random2(2));
}

static item_def _box_firearm(int level)
{
    const weapon_type w = random_choose_weighted(6, WPN_PISTOL, 4, WPN_SHOTGUN,
                                                 3, WPN_AUTO_RIFLE,
                                                 1, WPN_PLASMA_RIFLE);
    return _rolled_item(OBJ_WEAPONS, w, level);
}

static bool _same_kind(const item_def &a, const item_def &b)
{
    return a.base_type == b.base_type && a.sub_type == b.sub_type;
}

static void _push_unique(CrawlVector &v, const item_def &it)
{
    if (!it.defined())
        return;
    for (const auto &e : v)
        if (_same_kind(e.get_item(), it) && !is_artefact(it))
            return;
    v.push_back(it);
}

static void _roll_box_contents(CrawlVector &v, int tier)
{
    const int depth = max(1, env.absdepth0 + 1);
    switch (tier)
    {
    case BOX_CARDBOARD:
        // Small but useful: a consumable stack, and either another one,
        // some gold, or (sometimes) a gun.
        _push_unique(v, _box_consumable());
        for (int tries = 0; tries < 6 && v.size() < 2; ++tries)
        {
            if (one_chance_in(4))
                _push_unique(v, _box_firearm(depth));
            else if (one_chance_in(3))
                _push_unique(v, _rolled_item(OBJ_GOLD, 0, depth,
                                             20 + random2(15 + depth * 6)));
            else
                _push_unique(v, _box_consumable());
        }
        break;

    case BOX_STEEL:
        // One piece of good gear, one wand or evoker, one firearm or
        // knowledge (a manual or spellbook).
        _push_unique(v, _rolled_acquirement(coinflip() ? OBJ_ARMOUR
                                                       : OBJ_WEAPONS));
        _push_unique(v, _rolled_item(OBJ_WANDS, OBJ_RANDOM, ISPEC_GOOD_ITEM));
        if (coinflip())
            _push_unique(v, _box_firearm(ISPEC_GOOD_ITEM));
        else
            _push_unique(v, _rolled_acquirement(OBJ_BOOKS));
        break;

    case BOX_GILDED:
    case BOX_PRISMATIC:
    {
        // Acquirement-quality choices across classes the character can use.
        for (auto cls : shuffled_acquirement_classes(true))
        {
            if (v.size() >= 3)
                break;
            _push_unique(v, _rolled_acquirement(cls));
        }
        if (tier == BOX_PRISMATIC)
        {
            // Something extraordinary: an artefact, possibly a named one.
            item_def art;
            for (int tries = 0; tries < 12 && !is_artefact(art); ++tries)
            {
                art = _rolled_item(random_choose(OBJ_WEAPONS, OBJ_ARMOUR,
                                                 OBJ_JEWELLERY),
                                   OBJ_RANDOM, ISPEC_RANDART);
            }
            _push_unique(v, art);
        }
        break;
    }
    }

    // Never leave a box empty.
    if (v.empty())
        _push_unique(v, _rolled_item(OBJ_POTIONS, POT_HEAL_WOUNDS,
                                     ISPEC_GOOD_ITEM, 2));
}

item_def dsys_make_box_item(int tier, const string &reason)
{
    item_def box;
    box.base_type = OBJ_MISCELLANY;
    box.sub_type  = MISC_REWARD_BOX;
    box.quantity  = 1;
    box.plus      = max(0, min((int)BOX_PRISMATIC, tier));
    box.flags    |= ISFLAG_IDENTIFIED;
    box.rnd       = 1 + random2(255); // appearance seed; saves require one
    box.props[BOX_REASON_KEY] = reason;
    box.props[BOX_ITEMS_KEY].new_vector(SV_ITEM);
    _roll_box_contents(box.props[BOX_ITEMS_KEY].get_vector(), box.plus);
    return box;
}

void dsys_give_box(int tier, const string &reason)
{
    if (!in_bounds(you.pos()))
        return;
    item_def box = dsys_make_box_item(tier, reason);
    // Straight into the pack, so it can be opened from the bag at once; the
    // floor is the fallback when the pack is full.
    mprf(MSGCH_GOD, "A %s box drops out of thin air.",
         dsys_box_tier_name(box.plus));
    if (inv_count() < ENDOFPACK && move_item_to_inv(box))
        return;
    if (copy_item_to_grid(box, you.pos()) != NON_ITEM)
        mpr("Your pack is full, so it lands at your feet.");
}

bool dsys_open_box(item_def &box)
{
    if (!box.props.exists(BOX_ITEMS_KEY))
    {
        // Shouldn't happen; make one rather than leave a dud.
        box.props[BOX_ITEMS_KEY].new_vector(SV_ITEM);
        _roll_box_contents(box.props[BOX_ITEMS_KEY].get_vector(), box.plus);
    }
    const CrawlVector &contents = box.props[BOX_ITEMS_KEY].get_vector();
    // Short enough for a phone-width popup.
    const string title = uppercase_first(make_stringf("%s box: take one",
                                         dsys_box_tier_name(box.plus)));
    if (!choose_from_item_list(contents, title))
    {
        mpr("You close the lid again. The contents will wait.");
        return false;
    }
    if (one_chance_in(3))
    {
        _say_one({
            "Enjoy. Or don't. We already got the footage.",
            "A fine choice. The other options are being incinerated.",
            "Congratulations! Terms and conditions apply.",
            "That one was sponsored by nobody. Nobody wanted to.",
            "Somewhere, a bookmaker just lost money on you.",
        });
    }
    return true;
}

string dsys_box_description(const item_def &box)
{
    string out = make_stringf("A %s reward box, delivered by the System. ",
                              dsys_box_tier_name(box.plus));
    if (box.props.exists(BOX_REASON_KEY))
    {
        out += make_stringf("It was awarded for: %s. ",
                            box.props[BOX_REASON_KEY].get_string().c_str());
    }
    if (box.props.exists(BOX_ITEMS_KEY))
    {
        out += make_stringf("Something inside rattles; it holds %d choice%s. ",
                            box.props[BOX_ITEMS_KEY].get_vector().size(),
                            box.props[BOX_ITEMS_KEY].get_vector().size() == 1
                                ? "" : "s");
    }
    out += "Evoke it to open it and pick one thing. What it contains was "
           "decided when it was made: closing the lid changes nothing.";
    return out;
}

// ---------------------------------------------------------------------------
// Kills
// ---------------------------------------------------------------------------

void dsys_knocked_back(const actor &victim)
{
    if (victim.is_monster())
        const_cast<actor &>(victim).as_monster()->props[KNOCKED_KEY] = you.num_turns;
}

static bool _settlement_alive_here()
{
    if (env.properties.exists(BETRAYED_KEY))
        return false;
    for (monster_iterator mi; mi; ++mi)
        if (mi->type == MONS_SETTLER && mi->alive() && mi->attitude != ATT_HOSTILE)
            return true;
    return false;
}

void dsys_monster_died(monster &mons, killer_type killer, int /*killer_index*/,
                       bool pet_kill, bool gives_xp)
{
    if (crawl_state.game_is_arena())
        return;

    const bool by_you = YOU_KILL(killer) || pet_kill;

    if (mons.type == MONS_SETTLER && YOU_KILL(killer))
        dsys_player_attacked(mons);

    if (!by_you || !gives_xp)
        return;

    _award("first_blood");

    const item_def *wpn = you.weapon();
    // Ranged weapon kills arrive as KILL_YOU from the ranged attack.
    if ((killer == KILL_YOU_MISSILE || killer == KILL_YOU) && wpn
        && is_firearm(*wpn))
        _award("firearm_kill");

    // Several kills in one moment (piercing shots, explosions, bursts).
    if (you.props.exists(KILLTURN_KEY)
        && you.props[KILLTURN_KEY].get_int() == you.num_turns)
    {
        you.props[KILLCOUNT_KEY] = you.props[KILLCOUNT_KEY].get_int() + 1;
        if (you.props[KILLCOUNT_KEY].get_int() >= 3)
            _award("collateral");
    }
    else
    {
        you.props[KILLTURN_KEY] = you.num_turns;
        you.props[KILLCOUNT_KEY] = 1;
    }

    const mon_threat_level_type threat = mons_threat_level(mons, true);
    const bool own_work = !pet_kill
        && mons.damage_total > 0 && mons.damage_friendly * 2 > mons.damage_total;

    if (mons_is_unique(mons.type))
        _award("unique_kill");

    if (threat == MTHRT_NASTY && own_work)
        _award("punching_up");

    if (threat >= MTHRT_TOUGH && threat != MTHRT_UNDEF && !pet_kill
        && you.hp * 5 <= you.hp_max)
    {
        _award("by_a_thread");
    }

    if (mons.props.exists(KNOCKED_KEY)
        && mons.props[KNOCKED_KEY].get_int() >= you.num_turns - 1)
    {
        _award("physics");
    }

    if (mons.type == MONS_RAIDER_CHIEF && _settlement_alive_here())
    {
        mpr("Cheering echoes from the settlement.");
        _award("neighbour");
    }

    if (mons.type == MONS_RAIDER_CHIEF && one_chance_in(2))
    {
        _say_one({
            "And the crowd goes mild.",
            "Management would like to remind raiders that they are replaceable.",
        });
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

        // Break the bars around them.
        for (adjacent_iterator bi(m->pos()); bi; ++bi)
            if (env.grid(*bi) == DNGN_GRATE)
                dungeon_terrain_changed(*bi, DNGN_FLOOR);
        mpr("You wrench the bars open.");

        if (you.allies_forbidden())
        {
            mprf(MSGCH_TALK, "%s says: \"Thank you. I'll make my own way.\" "
                 "They press something into your hand and slip away.",
                 m->name(DESC_THE).c_str());
            dsys_give_box(BOX_CARDBOARD, "a grateful captive");
            monster_die(*m, KILL_RESET, NON_ITEM, true);
        }
        else
        {
            m->attitude = ATT_FRIENDLY;
            m->flags |= MF_NO_REWARD;
            m->behaviour = BEH_SEEK;
            m->foe = MHITNOT;
            mons_att_changed(m);
            mprf(MSGCH_TALK, "%s says: \"I owe you. I'm with you, if you'll "
                 "have me.\"", m->name(DESC_THE).c_str());
        }
        const int rescues = you.props[RESCUES_KEY].get_int() + 1;
        you.props[RESCUES_KEY] = rescues;
        _award("rescue");
        if (rescues >= 3)
            _award("rescue_3");
        return;
    }
}

// ---------------------------------------------------------------------------
// Regions: distinct environments discovered during ordinary exploration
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
    mprf(MSGCH_GOD, "<cyan>Region discovered: %s</cyan>", name.c_str());
    const int found = you.props[REGIONS_KEY].get_int() + 1;
    you.props[REGIONS_KEY] = found;
    _award("region_1");
    if (found >= 5)
        _award("region_5");
}

// ---------------------------------------------------------------------------
// Interventions: what the System does to you on arrival
// ---------------------------------------------------------------------------

enum intervention_type
{
    INT_HEAL,
    INT_SUPPLY,
    INT_MAP,
    INT_GUESTS,
    INT_FEE,
    INT_SPOTLIGHT,
    INT_GIFT,
    INT_VOTE,
};

static void _intervene()
{
    if (crawl_state.game_is_arena() || crawl_state.game_is_sprint()
        || crawl_state.game_is_tutorial() || crawl_state.game_is_hints()
        || player_in_branch(BRANCH_TEMPLE) || player_in_branch(BRANCH_ABYSS)
        || player_in_branch(BRANCH_ZIGGURAT)
        || env.absdepth0 < 1)
    {
        return;
    }
    // Not every floor, and not two floors running.
    if (you.props.exists(LAST_INTERVENE)
        && you.props[LAST_INTERVENE].get_int() >= you.num_turns - 1
        || !x_chance_in_y(2, 5))
    {
        return;
    }
    if (you.props.exists(LAST_INTERVENE + string("_lvl"))
        && you.props[LAST_INTERVENE + string("_lvl")].get_int()
           == env.absdepth0 - 1)
    {
        return;
    }
    you.props[LAST_INTERVENE + string("_lvl")] = env.absdepth0;
    you.props[LAST_INTERVENE] = you.num_turns;

    const intervention_type what = random_choose_weighted(
        you.hp < you.hp_max ? 3 : 0, INT_HEAL,
        3, INT_SUPPLY,
        2, INT_MAP,
        3, INT_GUESTS,
        you.gold >= 40 ? 2 : 0, INT_FEE,
        1, INT_SPOTLIGHT,
        1, INT_GIFT,
        2, INT_VOTE);

    switch (what)
    {
    case INT_HEAL:
        _say_one({
            "Hydration break! Don't get used to it.",
            "Our insurers insist you be alive for at least one more floor.",
        });
        inc_hp(you.hp_max);
        inc_mp(you.max_magic_points);
        mpr("You feel completely restored.");
        break;
    case INT_SUPPLY:
        _say_one({
            "Supply drop! It's mostly packing material.",
            "A care package. Somebody out there cares. Briefly.",
        });
        dsys_give_box(one_chance_in(5) ? BOX_STEEL : BOX_CARDBOARD,
                      "a System supply drop");
        break;
    case INT_MAP:
        _say_one({
            "Someone leaked the floor plans. Totally not us.",
            "Here's the map. Spoilers, there are monsters on it.",
        });
        magic_mapping(GDM, 75, false);
        break;
    case INT_GUESTS:
    {
        _say_one({
            "This floor was dull, so we invited some guests.",
            "Viewers were bored. We fixed that. For them.",
            "Delivery for you! It has teeth.",
        });
        const int n = 1 + random2(2) + (env.absdepth0 > 6 ? 1 : 0);
        for (int i = 0; i < n; ++i)
        {
            mgen_data mg(WANDERING_MONSTER);
            mg.proximity = PROX_AWAY_FROM_PLAYER;
            mg.foe = MHITYOU;
            mg.behaviour = BEH_SEEK;
            mons_place(mg);
        }
        break;
    }
    case INT_FEE:
    {
        const int fee = max(10, you.gold / 4);
        _say_one({
            "Processing fee. Don't ask what it processes.",
            "Your continued existence has incurred a surcharge.",
        });
        you.del_gold(fee);
        mprf("%d gold vanishes from your pack.", fee);
        break;
    }
    case INT_SPOTLIGHT:
        _say_one({
            "Spotlight on you! Everyone wave!",
            "We've told the whole floor you're here. You're welcome.",
        });
        noisy(25, you.pos(), "A fanfare blares from nowhere!");
        break;
    case INT_GIFT:
        _say_one({
            "A free upgrade. Side effects are a feature.",
            "We've made some adjustments. Hold still.",
        });
        if (!mutate(RANDOM_GOOD_MUTATION, "the System", true, false, false, true))
            dsys_give_box(BOX_STEEL, "a declined System upgrade");
        break;
    case INT_VOTE:
        if (x_chance_in_y(3, 5))
        {
            _say("The audience voted, and they like you. Today.");
            potionlike_effect(random_choose(POT_HASTE, POT_MIGHT,
                                            POT_RESISTANCE), 40);
        }
        else
        {
            _say("The audience voted. Sorry. Democracy.");
            you.slow_down(nullptr, 10 + random2(10));
        }
        break;
    }
}

void dsys_new_level_arrived()
{
    you.props[ARRIVAL_KEY] = true;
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
    {
        if (!_award("rune"))
            dsys_give_box(BOX_STEEL, "another rune");
    }
    else if (type == "god.worship")
        _award("worship");
    UNUSED(milestone);
}

void dsys_done_exploring()
{
    const string key = EXPLORED_LEVEL_KEY;
    if (env.properties.exists(key))
        return;
    env.properties[key] = true;
    const int n = you.props[EXPLORED_KEY].get_int() + 1;
    you.props[EXPLORED_KEY] = n;
    _award("explored_1");
    if (n >= 5)
        _award("explored_5");
}

void dsys_used_unknown(object_class_type cls)
{
    if (cls == OBJ_POTIONS)
        _award("potion_gamble");
    else if (cls == OBJ_SCROLLS)
        _award("scroll_gamble");
}

void dsys_bought_item()
{
    _award("shopper");
}

void dsys_mutated()
{
    _award("mutated");
}

// ---------------------------------------------------------------------------
// Per-turn checks
// ---------------------------------------------------------------------------

void dsys_greet()
{
    // The System is in charge from the first turn.
    if (you.props.exists(GREETED_KEY) || crawl_state.game_is_tutorial()
        || crawl_state.game_is_sprint() || crawl_state.game_is_arena())
    {
        return;
    }
    you.props[GREETED_KEY] = true;
    _say_one({
        "Welcome, crawler! You have been selected. There is no opt-out.",
        "Good news: you are famous now. Bad news: everything else.",
        "Hello, new arrival! Please keep your limbs inside the dungeon.",
    });
    _say("Do something worth watching and we'll send you a box. "
         "Open it to pick a prize.");
}

void dsys_turn_update()
{
    if (crawl_state.game_is_arena() || !you.on_current_level)
        return;

    dsys_greet();

    if (you.props.exists(ARRIVAL_KEY))
    {
        you.props.erase(ARRIVAL_KEY);
        _intervene();
    }

    // Close calls.
    if (you.hp > 0 && you.hp * 100 <= you.hp_max * 15)
    {
        if (!you.props.exists(LOWHP_KEY))
        {
            you.props[LOWHP_KEY] = true;
            if (one_chance_in(3))
            {
                _say_one({
                    "Ooh. The ratings on this.",
                    "Don't die yet, we have an ad break coming up.",
                    "We're legally required to say: please stop bleeding.",
                });
            }
        }
    }
    else if (you.props.exists(LOWHP_KEY) && you.hp >= you.hp_max)
    {
        you.props.erase(LOWHP_KEY);
        _award("close_call");
    }

    _check_rescue();
    _check_region();
}
