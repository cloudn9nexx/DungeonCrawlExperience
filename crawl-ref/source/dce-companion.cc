/**
 * @file
 * @brief Companions: creatures of the dungeon calmed and bonded with treats.
 *
 * A bonded creature keeps its species' body and abilities and starts its own
 * companion advancement at level 1. Its kills raise its level (the crawler
 * gets the usual experience for an ally's kill), and levels bring tougher
 * hide, regeneration, quicker reactions and bursts of strength. A harness
 * protects it, treats heal it, and between major floors it travels only in
 * a companion carrier. Companions are not crawlers: they don't take boxes,
 * classes or races.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "act-iter.h"
#include "attitude-change.h"
#include "coordit.h"
#include "directn.h"
#include "env.h"
#include "item-name.h"
#include "item-prop.h"
#include "item-status-flag-type.h"
#include "items.h"
#include "message.h"
#include "mon-behv.h"
#include "mon-death.h"
#include "mon-place.h"
#include "mon-tentacle.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "random.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "view.h"

#define PET_KEY      "dce_pet"
#define LEVEL_KEY    "dce_pet_level"
#define XP_KEY       "dce_pet_xp"
#define AC_KEY       "dce_pet_ac"
#define HARNESS_KEY  "dce_pet_harness"
#define MIGHT_TURN   "dce_pet_might_turn"
#define CALMED_KEY   "dce_calmed"
#define USES_KEY     "dce_uses"
#define CARRIED_KEY  "dce_carried"
#define CARRIED_NAME "dce_carried_name"

static const int MAX_PET_LEVEL = 10;

bool dce_is_companion(const monster &mons)
{
    return mons.props.exists(PET_KEY) && mons.friendly();
}

static int _pet_level(const monster &mons)
{
    return mons.props.exists(LEVEL_KEY) ? mons.props[LEVEL_KEY].get_int() : 1;
}

/// Creatures that can be befriended: living animals of the dungeon, not
/// bosses or people.
bool dce_companion_candidate(const monster &mons)
{
    if (dce_is_companion(mons) || mons.is_summoned() || mons_is_unique(mons.type)
        || dce_boss_rank(mons) || mons.props.exists("dsys_arena_mon")
        || mons.is_firewood() || mons_is_tentacle_or_tentacle_segment(mons.type)
        || mons.type == MONS_SETTLER || mons.type == MONS_CAPTIVE_CRAWLER
        || mons.type == MONS_SAFE_ROOM_GUIDE)
    {
        return false;
    }
    if (!(mons.holiness() & MH_NATURAL))
        return false;
    if (mons_intel(mons) != I_ANIMAL)
        return false;
    // Too strong to be won over yet.
    return mons.get_hit_dice() <= you.experience_level + 4;
}

item_def dce_make_treat(int qty)
{
    item_def it;
    it.base_type = OBJ_MISCELLANY;
    it.sub_type = MISC_BONDING_TREAT;
    it.quantity = 1;
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255); // appearance seed; saves reject 0
    it.props[USES_KEY] = max(1, qty);
    return it;
}

item_def dce_make_carrier()
{
    item_def it;
    it.base_type = OBJ_MISCELLANY;
    it.sub_type = MISC_COMPANION_CARRIER;
    it.quantity = 1;
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255); // appearance seed; saves reject 0
    return it;
}

static void _use_up_treat(item_def &treat)
{
    const int uses = dce_item_uses(treat) - 1;
    if (uses <= 0)
        dec_inv_item_quantity(treat.link, 1);
    else
        treat.props[USES_KEY] = uses;
}

static string _pet_name()
{
    static const char *names[] =
    {
        "Biscuit", "Nibbles", "Pickle", "Rumble", "Sprocket", "Tater",
        "Mops", "Gristle", "Clover", "Bandit", "Fidget", "Waffles",
        "Crumb", "Muddle", "Pepper", "Scrap",
    };
    return RANDOM_ELEMENT(names);
}

static void _bond(monster &m)
{
    m.attitude = ATT_FRIENDLY;
    m.flags |= MF_NO_REWARD;
    m.flags &= ~MF_WAS_NEUTRAL;
    m.behaviour = BEH_SEEK;
    m.foe = MHITNOT;
    m.del_ench(ENCH_FEAR, true);
    m.props.erase(CALMED_KEY);
    m.props.erase("dce_stray");
    m.props[PET_KEY] = true;
    m.props[LEVEL_KEY] = 1;
    m.props[XP_KEY] = 0;
    if (m.mname.empty())
        m.mname = _pet_name();
    mons_att_changed(&m);
    mprf(MSGCH_FRIEND_ACTION, "%s eats from your hand and decides you're its "
         "crawler. Meet %s, your level 1 companion.",
         m.name(DESC_THE, true).c_str(), m.mname.c_str());
    dsys_award("bonded", m.mname);
    dce_guide_topic("companions");
}

/// Pick the creature to feed: an adjacent candidate or companion.
static monster *_treat_target()
{
    vector<monster *> options;
    for (adjacent_iterator ai(you.pos()); ai; ++ai)
    {
        monster *m = monster_at(*ai);
        if (m && you.can_see(*m)
            && (dce_companion_candidate(*m) || dce_is_companion(*m)))
        {
            options.push_back(m);
        }
    }
    if (options.size() == 1)
        return options[0];
    if (options.empty())
        return nullptr;

    dist spd;
    direction_chooser_args args;
    args.restricts = DIR_TARGET;
    args.mode = TARG_ANY;
    args.range = 1;
    args.needs_path = false;
    args.top_prompt = "Offer a treat to which creature?";
    direction(spd, args);
    if (!spd.isValid)
        return nullptr;
    monster *m = monster_at(spd.target);
    if (!m || grid_distance(m->pos(), you.pos()) > 1)
        return nullptr;
    return m;
}

bool dce_use_treat(item_def &treat)
{
    monster *m = _treat_target();
    if (!m)
    {
        mpr("You need a creature next to you to offer a treat to. Animals "
            "that aren't fighting you, or that you've beaten into submission, "
            "can be won over.");
        dce_guide_topic("companions");
        return false;
    }

    if (dce_is_companion(*m))
    {
        if (m->hit_points >= m->max_hit_points)
        {
            mprf("%s isn't hungry.", m->name(DESC_THE).c_str());
            return false;
        }
        m->heal(max(5, m->max_hit_points / 2));
        mprf("%s wolfs down the treat and looks much better.",
             m->name(DESC_THE).c_str());
        _use_up_treat(treat);
        you.turn_is_over = true;
        return true;
    }

    if (!dce_companion_candidate(*m))
    {
        mprf("%s has no interest in your treats.", m->name(DESC_THE).c_str());
        return false;
    }

    if (dce_companion_count() >= dce_companion_allowance())
    {
        mprf("You can't look after another companion (you have %d of %d; "
             "Charisma raises the limit).", dce_companion_count(),
             dce_companion_allowance());
        return false;
    }

    // Hostility has to be resolved before a bond can form. A hostile animal
    // can be calmed once hurt enough (the threshold grows with Charisma and
    // Animal Handling) or frightened.
    const int res = max(0, dce_social_resistance(*m));
    const string ctx_calm = make_stringf("calm:%d", (int)m->mid);
    const string ctx_bond = make_stringf("bond:%d", (int)m->mid);
    const bool stray = m->props.exists("dce_stray");
    if (!m->props.exists(CALMED_KEY) && !stray)
    {
        if (m->attitude == ATT_HOSTILE
            && m->hit_points * 100 > m->max_hit_points * dce_calm_threshold()
            && !m->has_ench(ENCH_FEAR))
        {
            mprf("%s snaps at the treat and at your fingers. It's still "
                 "fighting you (it can be calmed below %d%% health, or when "
                 "frightened).", m->name(DESC_THE).c_str(), dce_calm_threshold());
            you.turn_is_over = true;
            return true;
        }
        if (dce_check_blocked(ctx_calm, "animal_handling", -res))
        {
            mprf("%s won't take a treat from you again. Something has to "
                 "change first.", m->name(DESC_THE).c_str());
            return false;
        }
        you.turn_is_over = true;
        _use_up_treat(treat);
        if (!dce_check("animal_handling", DIFF_STANDARD, -res, ctx_calm, true))
        {
            mprf("%s knocks the treat away.", m->name(DESC_THE).c_str());
            if (m->attitude != ATT_HOSTILE && m->props.exists("dce_wary"))
                dce_social_escalate(*m);
            return true;
        }
        m->props[CALMED_KEY] = true;
        if (m->attitude == ATT_HOSTILE)
            dce_set_wary(*m);
        mprf("%s takes the treat warily and stops fighting. Another treat "
             "might win it over.", m->name(DESC_THE).c_str());
        dsys_social_attempt(*m, "animal_handling", true);
        return true;
    }

    if (dce_check_blocked(ctx_bond, "animal_handling", -res))
    {
        mprf("%s isn't ready to trust you, and nothing has changed.",
             m->name(DESC_THE).c_str());
        return false;
    }
    you.turn_is_over = true;
    _use_up_treat(treat);
    if (!dce_check("animal_handling", DIFF_DIFFICULT, -res, ctx_bond, true))
    {
        mprf("%s eats the treat but keeps its distance.", m->name(DESC_THE).c_str());
        return true;
    }
    _bond(*m);
    return true;
}

// ---------------------------------------------------------------------------
// People: rescued survivors, mercenaries, surrendered fighters
// ---------------------------------------------------------------------------

#define RECRUIT_KEY "dce_recruit"

int dce_companion_count()
{
    int n = 0;
    for (monster_iterator mi; mi; ++mi)
        if (mi->friendly() && (mi->props.exists(PET_KEY)
                               || mi->props.exists(RECRUIT_KEY)))
        {
            ++n;
        }
    for (const item_def &it : you.inv)
        if (it.defined() && it.is_type(OBJ_MISCELLANY, MISC_COMPANION_CARRIER)
            && it.props.exists(CARRIED_KEY))
        {
            ++n;
        }
    return n;
}

static bool _person(const monster &m)
{
    return mons_intel(m) >= I_HUMAN && (m.holiness() & MH_NATURAL)
           && !m.is_summoned() && !dce_boss_rank(m) && !mons_is_unique(m.type)
           && m.type != MONS_SAFE_ROOM_GUIDE && !m.props.exists("dce_role_merchant");
}

static string _recruit_kind(const monster &m)
{
    if (!_person(m) || m.friendly())
        return "";
    if (m.type == MONS_CAPTIVE_CRAWLER || m.type == MONS_SETTLER)
        return m.props.exists("dce_rescued") || m.type == MONS_SETTLER
               ? "survivor" : "";
    const string f = dce_faction_of(m);
    if (f.rfind("raiders:", 0) == 0 || f.rfind("warren:", 0) == 0)
    {
        if (m.props.exists("dce_surrendered"))
            return "surrendered";
        if (m.attitude != ATT_HOSTILE)
            return "mercenary";
    }
    return "";
}

bool dce_recruit_possible(const monster &m)
{
    return !_recruit_kind(m).empty() && dce_use_based_skills();
}

string dce_recruit_label(const monster &m)
{
    const string k = _recruit_kind(m);
    return k == "mercenary" ? "Hire them for the rest of the floor (30 gold)"
         : k == "surrendered" ? "Take them on as a follower"
                              : "Ask them to come with you";
}

string dce_recruit_skill(const monster &m)
{
    return _recruit_kind(m) == "survivor" ? "conversation" : "negotiation";
}

string dce_recruit_cost(const monster &m)
{
    return _recruit_kind(m) == "mercenary"
        ? "one action; 30 gold up front, no refund; uses a companion slot"
        : "one action; uses a companion slot";
}

/// Bring a person into the party (the check has already succeeded).
bool dce_recruit(monster &m, const string &how)
{
    const string k = _recruit_kind(m);
    if (k.empty())
        return false;
    if (dce_companion_count() >= dce_companion_allowance())
    {
        mprf("You already have all the companions you can lead (%d).",
             dce_companion_allowance());
        return false;
    }
    if (k == "mercenary")
    {
        if (you.gold < 30)
        {
            mpr("You don't have the 30 gold.");
            return false;
        }
        you.del_gold(30);
        m.props["dce_contract_floor"] = dce_floor_here();
    }
    m.attitude = ATT_FRIENDLY;
    m.flags |= MF_NO_REWARD;
    m.behaviour = BEH_SEEK;
    m.foe = MHITNOT;
    m.props.erase("dce_surrendered");
    m.props.erase("dce_wary");
    m.props[RECRUIT_KEY] = k;
    mons_att_changed(&m);
    mprf(MSGCH_FRIEND_ACTION, "%s joins you%s.", m.name(DESC_THE).c_str(),
         k == "mercenary" ? " for the rest of the floor" : "");
    dce_relationship_event(m, "recruited", 5);
    dsys_award("recruited", m.name(DESC_PLAIN, true) + "|" + how);
    return true;
}

// ---------------------------------------------------------------------------
// Advancement
// ---------------------------------------------------------------------------

static int _xp_for_level(int lvl)
{
    return 10 * (lvl - 1) * (lvl - 1);
}

static void _level_up(monster &pet)
{
    const int lvl = _pet_level(pet) + 1;
    pet.props[LEVEL_KEY] = lvl;
    pet.set_hit_dice(pet.get_hit_dice() + 1);
    const int gain = max(3, pet.max_hit_points / 8);
    pet.max_hit_points += gain;
    pet.hit_points += gain;
    if (lvl % 2 == 0)
        pet.props[AC_KEY] = (pet.props.exists(AC_KEY)
                             ? pet.props[AC_KEY].get_int() : 0) + 1;
    mprf(MSGCH_FRIEND_ACTION, "%s reaches companion level %d!",
         pet.name(DESC_THE).c_str(), lvl);
    switch (lvl)
    {
    case 3:
        mprf(MSGCH_FRIEND_ACTION, "%s now heals its wounds as it travels.",
             pet.name(DESC_THE).c_str());
        break;
    case 5:
        mprf(MSGCH_FRIEND_ACTION, "%s has learned to fight in bursts of fury.",
             pet.name(DESC_THE).c_str());
        dsys_award("companion_veteran", pet.mname);
        break;
    case 7:
        mprf(MSGCH_FRIEND_ACTION, "%s moves with a veteran's speed.",
             pet.name(DESC_THE).c_str());
        pet.speed += 2;
        break;
    default:
        break;
    }
}

void dce_companion_kill(monster &pet, monster &victim)
{
    if (!dce_is_companion(pet))
        return;
    const int hd = victim.get_hit_dice();
    pet.props[XP_KEY] = pet.props[XP_KEY].get_int() + hd * hd + 2;
    while (_pet_level(pet) < MAX_PET_LEVEL
           && pet.props[XP_KEY].get_int() >= _xp_for_level(_pet_level(pet) + 1))
    {
        _level_up(pet);
    }
}

void dce_companion_turn()
{
    for (monster_iterator mi; mi; ++mi)
    {
        monster &pet = **mi;
        // A mercenary's contract runs out with the floor it was signed on.
        if (pet.friendly() && pet.props.exists("dce_contract_floor")
            && pet.props["dce_contract_floor"].get_int() != dce_floor_here())
        {
            pet.props.erase("dce_contract_floor");
            pet.props.erase(RECRUIT_KEY);
            pet.attitude = ATT_GOOD_NEUTRAL;
            pet.behaviour = BEH_WANDER;
            mons_att_changed(&pet);
            if (you.can_see(pet))
            {
                mprf("%s says: \"Contract's up. Good luck down here.\"",
                     pet.name(DESC_THE).c_str());
            }
            continue;
        }
        if (!dce_is_companion(pet))
            continue;
        const int lvl = _pet_level(pet);
        if (lvl >= 3 && pet.hit_points < pet.max_hit_points
            && x_chance_in_y(lvl, 10))
        {
            pet.heal(1);
        }
        if (lvl >= 5 && pet.foe != MHITNOT && pet.get_foe()
            && !pet.has_ench(ENCH_MIGHT)
            && (!pet.props.exists(MIGHT_TURN)
                || pet.props[MIGHT_TURN].get_int() + 50 <= you.num_turns))
        {
            pet.props[MIGHT_TURN] = you.num_turns;
            pet.add_ench(mon_enchant(ENCH_MIGHT, &you, 100));
            if (you.can_see(pet))
                mprf("%s snarls and surges with fury.", pet.name(DESC_THE).c_str());
        }
    }
}

int dce_companion_ac_bonus(const monster &mons)
{
    if (!mons.props.exists(PET_KEY))
        return 0;
    return (mons.props.exists(AC_KEY) ? mons.props[AC_KEY].get_int() : 0)
           + (mons.props.exists(HARNESS_KEY) ? 4 : 0);
}

bool dce_apply_harness()
{
    for (adjacent_iterator ai(you.pos()); ai; ++ai)
    {
        monster *m = monster_at(*ai);
        if (!m || !dce_is_companion(*m) || m->props.exists(HARNESS_KEY))
            continue;
        m->props[HARNESS_KEY] = true;
        mprf("You buckle a padded harness onto %s.", m->name(DESC_THE).c_str());
        return true;
    }
    mpr("You need an unharnessed companion next to you.");
    return false;
}

string dce_companion_description(const monster &mons)
{
    if (!dce_is_companion(mons))
    {
        if (dce_companion_candidate(mons))
        {
            return mons.attitude == ATT_HOSTILE
                ? "\nIt could be won over with bonding treats once it stops "
                  "fighting you (beat it down first)."
                : "\nIt could be won over with bonding treats.";
        }
        return "";
    }
    const int lvl = _pet_level(mons);
    string out = make_stringf("\n%s is your companion, level %d (%d xp; next "
                              "level at %d).", mons.mname.c_str(), lvl,
                              mons.props[XP_KEY].get_int(),
                              _xp_for_level(min(MAX_PET_LEVEL, lvl + 1)));
    if (lvl >= 3)
        out += " It regenerates.";
    if (lvl >= 5)
        out += " It fights in bursts of fury.";
    if (mons.props.exists(HARNESS_KEY))
        out += " It wears a protective harness.";
    out += " Treats heal it. Between floors it travels only in a companion "
           "carrier.";
    return out;
}

/// Companions follow through passages within a floor, but cross between
/// major floors only inside a carrier.
bool dce_companion_may_follow(const monster &mons)
{
    if (!mons.props.exists(PET_KEY))
        return true;
    return !dce_descent_at(you.pos());
}

// ---------------------------------------------------------------------------
// Carrier
// ---------------------------------------------------------------------------

bool dce_use_carrier(item_def &carrier)
{
    if (carrier.props.exists(CARRIED_KEY))
    {
        monster *m = get_free_monster();
        if (!m)
        {
            mpr("There's no room here to let it out.");
            return false;
        }
        *m = carrier.props[CARRIED_KEY].get_monster();
        m->inv.init(NON_ITEM);
        m->set_position(coord_def());
        if (!m->find_place_to_live(true))
        {
            m->reset();
            mpr("There's no room here to let it out.");
            return false;
        }
        m->flags |= MF_JUST_SUMMONED;
        m->target.reset();
        m->foe = MHITNOT;
        m->behaviour = BEH_SEEK;
        env.mid_cache[m->mid] = m->mindex();
        mprf("You open the carrier and %s bounds out.", m->name(DESC_THE).c_str());
        carrier.props.erase(CARRIED_KEY);
        carrier.props.erase(CARRIED_NAME);
        you.turn_is_over = true;
        return true;
    }

    for (adjacent_iterator ai(you.pos()); ai; ++ai)
    {
        monster *m = monster_at(*ai);
        if (!m || !dce_is_companion(*m))
            continue;
        const string name = m->name(DESC_A, true);
        monster copy = *m;
        copy.inv.init(NON_ITEM);
        copy.props.erase("dsys_cause");
        // Anything it was carrying stays on the floor.
        monster_die(*m, KILL_RESET_KEEP_ITEMS, NON_ITEM, true);
        carrier.props[CARRIED_KEY] = copy;
        carrier.props[CARRIED_NAME] = name;
        mprf("You coax %s into the carrier. It'll travel safely between "
             "floors now.", name.c_str());
        you.turn_is_over = true;
        return true;
    }
    mpr("Your carrier is empty. Stand next to a companion to put it in.");
    dce_guide_topic("companions");
    return false;
}
