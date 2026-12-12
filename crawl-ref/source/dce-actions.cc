/**
 * @file
 * @brief Crawler actions from practical skills and rank-5 milestones
 *        (Specification 01): Stunning Strike, Braced Thrust, Shield Bash,
 *        Feint, Demoralize, Read Intent, Distraction, Encourage, Break
 *        Restraint, Remote Detonation, field treatment, mechanical repair,
 *        electronic bypass and trap disarming. Native combat, status,
 *        knockback and fear do the work; cooldowns run on game time.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "mon-death.h"

#include "attitude-change.h"

#include "skills.h"

#include "ability.h"
#include "act-iter.h"
#include "coordit.h"
#include "directn.h"
#include "env.h"
#include "fight.h"
#include "item-prop.h"
#include "items.h"
#include "mapmark.h"
#include "map-knowledge.h"
#include "mgen-data.h"
#include "mon-place.h"
#include "melee-attack.h"
#include "message.h"
#include "mon-behv.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "prompt.h"
#include "spl-util.h"
#include "stringutil.h"
#include "target.h"
#include "terrain.h"
#include "traps.h"
#include "view.h"

#define COOLDOWN_KEY  "dce_cooldowns"      // ability -> elapsed_time ready
#define TCOOL_KEY     "dce_target_cool"    // monster: ability -> ready time
#define FEINT_KEY     "dce_feinted"        // monster: next attack -25%
#define ENCOURAGE_KEY "dce_encouraged"     // monster: until (+10% to hit)
#define DISTRACT_KEY  "dce_distracted"     // monster: until
#define APPROACH_KEY  "dce_approached"     // monster: turn it closed in

static const int TURN = BASELINE_DELAY;    // one ordinary turn of game time

// ---------------------------------------------------------------------------
// Cooldowns and per-attack modifiers
// ---------------------------------------------------------------------------

static int _cooldown_left(ability_type a)
{
    if (!you.props.exists(COOLDOWN_KEY))
        return 0;
    const CrawlHashTable &h = you.props[COOLDOWN_KEY].get_table();
    const string k = make_stringf("%d", (int)a);
    return h.exists(k) ? max(0, h[k].get_int() - you.elapsed_time) : 0;
}

static void _start_cooldown(ability_type a, int turns)
{
    you.props[COOLDOWN_KEY].get_table()[make_stringf("%d", (int)a)]
        = you.elapsed_time + turns * TURN;
}

static bool _cooling(ability_type a)
{
    const int left = _cooldown_left(a);
    if (left > 0)
    {
        mprf("That needs another %d turn%s to be ready.",
             (left + TURN - 1) / TURN, left > TURN ? "s" : "");
        return true;
    }
    return false;
}

static int next_attack_damage_pct = 100;

int dce_attack_damage_pct()
{
    return next_attack_damage_pct;
}

/// To-hit adjustment for an attack: a feinted creature's next attack is
/// 25% less accurate; an encouraged companion's are 10% more accurate.
int dce_to_hit_pct(const actor *attacker, bool consume)
{
    const monster *m = attacker ? attacker->as_monster() : nullptr;
    if (!m)
        return 100;
    int pct = 100;
    monster &mm = *const_cast<monster *>(m);
    if (mm.props.exists(FEINT_KEY))
    {
        pct -= 25;
        if (consume)
            mm.props.erase(FEINT_KEY);
    }
    if (mm.props.exists(ENCOURAGE_KEY)
        && mm.props[ENCOURAGE_KEY].get_int() > you.elapsed_time)
    {
        pct += 10;
    }
    return pct;
}

/// Pick a target among visible creatures within range.
static monster *_pick(int range, const char *prompt, bool hostile_only,
                      bool allies_only = false)
{
    dist spd;
    direction_chooser_args args;
    args.restricts = DIR_TARGET;
    args.mode = allies_only ? TARG_FRIEND : hostile_only ? TARG_HOSTILE : TARG_ANY;
    args.range = range;
    args.needs_path = false;
    args.top_prompt = prompt;
    direction(spd, args);
    if (!spd.isValid)
        return nullptr;
    monster *m = monster_at(spd.target);
    if (!m || !you.can_see(*m))
    {
        mpr("There's nobody there.");
        return nullptr;
    }
    if (grid_distance(m->pos(), you.pos()) > range)
    {
        mpr("That's too far away.");
        return nullptr;
    }
    return m;
}

static bool _unarmed()
{
    return !you.weapon();
}

/// One melee attack with a damage multiplier and attack-delay multiplier.
static bool _special_attack(monster &m, int dmg_pct, int delay_pct)
{
    next_attack_damage_pct = dmg_pct;
    const int hp_before = m.hit_points;
    melee_attack attk(&you, &m);
    attk.attack();
    next_attack_damage_pct = 100;
    you.time_taken = div_rand_round(you.time_taken * delay_pct, 100);
    you.turn_is_over = true;
    return attk.did_hit || m.hit_points < hp_before || !m.alive();
}

// ---------------------------------------------------------------------------
// Milestone and skill actions
// ---------------------------------------------------------------------------

static bool _milestone(const string &key)
{
    // Milestones need the permanent rank, unless equipment grants it.
    const bool perm = dce_is_pskill(key)
        ? dce_pskill_rank(key) >= 5
        : you.skills[str_to_skill(key)] >= 5;
    const bool granted = you.props.exists("dce_granted_milestones")
        && you.props["dce_granted_milestones"].get_table().exists(key);
    return perm || granted;
}

static spret _stunning_strike()
{
    if (!_unarmed())
    {
        mpr("Stunning Strike needs empty hands.");
        return spret::abort;
    }
    if (_cooling(ABIL_DCE_STUNNING_STRIKE))
        return spret::abort;
    monster *m = _pick(1, "Stunning Strike whom?", true);
    if (!m)
        return spret::abort;
    const bool hit = _special_attack(*m, 100, 125);
    _start_cooldown(ABIL_DCE_STUNNING_STRIKE, 5);
    if (hit && m->alive())
    {
        if (m->is_stationary() || mons_is_unique(m->type)
            || m->stasis() || m->has_ench(ENCH_PARALYSIS))
        {
            mprf("%s shrugs off the stunning blow.", m->name(DESC_THE).c_str());
        }
        else
        {
            m->add_ench(mon_enchant(ENCH_PARALYSIS, &you, TURN));
            mprf("%s reels, stunned!", m->name(DESC_THE).c_str());
        }
    }
    return spret::success;
}

static spret _braced_thrust()
{
    const item_def *w = you.weapon();
    if (!w || item_attack_skill(*w) != SK_POLEARMS)
    {
        mpr("Braced Thrust needs a polearm.");
        return spret::abort;
    }
    if (_cooling(ABIL_DCE_BRACED_THRUST))
        return spret::abort;
    monster *m = _pick(weapon_reach(*w) > 1 ? 2 : 1,
                       "Braced Thrust at whom?", true);
    if (!m)
        return spret::abort;
    // The bonus comes when the foe has just closed in on you.
    const bool approaching = m->props.exists(APPROACH_KEY)
        && m->props[APPROACH_KEY].get_int() >= you.num_turns - 1;
    if (approaching)
        mprf("You brace against %s's charge.", m->name(DESC_THE).c_str());
    _special_attack(*m, approaching ? 125 : 100, 125);
    _start_cooldown(ABIL_DCE_BRACED_THRUST, 5);
    return spret::success;
}

static spret _shield_bash()
{
    if (!you.shield())
    {
        mpr("Shield Bash needs a shield.");
        return spret::abort;
    }
    if (_cooling(ABIL_DCE_SHIELD_BASH))
        return spret::abort;
    monster *m = _pick(1, "Shield Bash whom?", true);
    if (!m)
        return spret::abort;
    const bool hit = _special_attack(*m, 50, 100);
    you.time_taken = player_speed();
    _start_cooldown(ABIL_DCE_SHIELD_BASH, 5);
    if (hit && m->alive())
        m->knockback(you, 1, 0, "shield bash");
    return spret::success;
}

static int _resistance_or_say(monster &m)
{
    const int r = dce_social_resistance(m);
    if (r < 0)
        mprf("%s isn't someone that works on.", m.name(DESC_THE).c_str());
    return r;
}

static spret _feint()
{
    if (_cooling(ABIL_DCE_FEINT))
        return spret::abort;
    monster *m = _pick(1, "Feint at whom?", true);
    if (!m)
        return spret::abort;
    const int res = _resistance_or_say(*m);
    if (res < 0)
        return spret::abort;
    _start_cooldown(ABIL_DCE_FEINT, 5);
    if (dce_check("deception", DIFF_ROUTINE, -res, "", true))
    {
        m->props[FEINT_KEY] = true;
        mprf("%s bites on your feint and leaves itself open.",
             m->name(DESC_THE).c_str());
    }
    else
        mprf("%s doesn't fall for it.", m->name(DESC_THE).c_str());
    return spret::success;
}

static spret _demoralize()
{
    monster *m = _pick(3, "Demoralize whom?", true);
    if (!m)
        return spret::abort;
    const int res = _resistance_or_say(*m);
    if (res < 0)
        return spret::abort;
    CrawlHashTable &cool = m->props[TCOOL_KEY].get_table();
    const string k = "demoralize";
    if (cool.exists(k) && cool[k].get_int() > you.elapsed_time)
    {
        mprf("%s won't be cowed again so soon.", m->name(DESC_THE).c_str());
        return spret::abort;
    }
    cool[k] = you.elapsed_time + 10 * TURN;
    const int attr = you.strength() >= dce_cha() ? DCE_STR : DCE_CHA;
    const int mods = dce_social_situation(*m, "intimidation", attr == DCE_STR) - res;
    if (dce_check("intimidation", DIFF_ROUTINE, mods, "", true, attr)
        && m->add_ench(mon_enchant(ENCH_FEAR, &you, 3 * TURN)))
    {
        behaviour_event(m, ME_SCARE, &you);
        mprf("%s loses its nerve!", m->name(DESC_THE).c_str());
    }
    else
    {
        mprf("%s isn't impressed.", m->name(DESC_THE).c_str());
        dce_social_escalate(*m);
    }
    return spret::success;
}

static spret _read_intent()
{
    monster *m = _pick(LOS_RADIUS, "Read whose intent?", false);
    if (!m)
        return spret::abort;
    if (dce_social_resistance(*m) < 0)
    {
        mprf("There's nothing behind %s's eyes to read.", m->name(DESC_THE).c_str());
        return spret::abort;
    }
    dce_reveal_intent(*m);
    return spret::success;
}

static spret _distract()
{
    monster *m = _pick(4, "Distract whom?", false);
    if (!m)
        return spret::abort;
    if (dce_intel_class(*m) <= DI_INSTINCTIVE || m->is_stationary())
    {
        mprf("%s pays no attention to your act.", m->name(DESC_THE).c_str());
        return spret::abort;
    }
    const int res = max(0, dce_social_resistance(*m));
    const string ctx = make_stringf("distract:%d", (int)m->mid);
    if (dce_check_blocked(ctx, "performance", -res))
    {
        mprf("%s has already seen through that routine.", m->name(DESC_THE).c_str());
        return spret::abort;
    }
    if (dce_check("performance", DIFF_ROUTINE, -res, ctx, true))
    {
        m->props[DISTRACT_KEY] = you.elapsed_time + 2 * TURN;
        m->props["dce_distract_pos"] = you.pos();
        mprf("%s turns to watch you, distracted.", m->name(DESC_THE).c_str());
    }
    else
        mprf("%s ignores your performance.", m->name(DESC_THE).c_str());
    return spret::success;
}

static spret _encourage()
{
    vector<monster *> pals;
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (mi->friendly() && dce_intel_class(**mi) >= DI_ANIMAL)
            pals.push_back(*mi);
    if (pals.empty())
    {
        mpr("You have nobody here to encourage.");
        return spret::abort;
    }
    monster *m = pals.size() == 1 ? pals[0]
                                  : _pick(LOS_RADIUS, "Encourage whom?", false, true);
    if (!m || !m->friendly())
        return spret::abort;
    if (m->props.exists(ENCOURAGE_KEY)
        && m->props[ENCOURAGE_KEY].get_int() > you.elapsed_time)
    {
        mprf("%s is already fired up.", m->name(DESC_THE).c_str());
        return spret::abort;
    }
    m->props[ENCOURAGE_KEY] = you.elapsed_time + 5 * TURN;
    mprf("You cheer %s on. It fights with new focus.", m->name(DESC_THE).c_str());
    return spret::success;
}

static spret _break_free()
{
    const bool held = you.attribute[ATTR_HELD];
    const bool grabbed = you.is_constricted();
    if (!held && !grabbed)
    {
        mpr("Nothing is holding you.");
        return spret::abort;
    }
    if (dce_check("athletics", DIFF_STANDARD, 0, "", true))
    {
        if (held)
            you.stop_being_caught();
        if (grabbed)
            you.stop_being_constricted(false, "break free of");
        mpr("You tear yourself free!");
    }
    else
        mpr("You strain, but can't break free.");
    return spret::success;
}

// ---------------------------------------------------------------------------
// Trap Handling, Explosives, Engineering, Electronics
// ---------------------------------------------------------------------------

/// Difficulty of disarming a trap, or -1 if it can't be.
static int _disarm_difficulty(trap_type t)
{
    switch (t)
    {
    case TRAP_NET:
#if TAG_MAJOR_VERSION == 34
    case TRAP_SPEAR:
    case TRAP_BOLT:
#endif
        return DIFF_STANDARD;
    case TRAP_PLATE:
    case TRAP_ALARM:
        return DIFF_DIFFICULT;
    case TRAP_TELEPORT:
    case TRAP_TELEPORT_PERMANENT:
        return DIFF_ADVANCED;
    default:
        return -1;
    }
}

bool dce_try_disarm(const coord_def &p)
{
    if (!dce_use_based_skills())
        return false;
    trap_def *t = trap_at(p);
    if (!t || !env.map_knowledge(p).seen() || !feat_is_trap(env.map_knowledge(p).feat()))
        return false;
    const bool own = dce_player_trap(p);
    const int diff = own ? DIFF_ROUTINE : _disarm_difficulty(t->type);
    if (diff < 0)
        return false;
    const string ctx = make_stringf("disarm:%d,%d", p.x, p.y);
    const int chance = dce_check_chance("trap_handling", diff);
    const string q = own
        ? make_stringf("Pick up your %s?", t->name(DESC_PLAIN).c_str())
        : make_stringf("Disarm the %s? (Trap Handling, %s)",
                       t->name(DESC_PLAIN).c_str(), dce_likelihood(chance));
    if (!yesno(q.c_str(), true, 'n'))
        return false;
    if (!own && dce_check_blocked(ctx, "trap_handling"))
    {
        mpr("You already failed with this one, and nothing has changed.");
        return true;
    }
    you.turn_is_over = true;
    const string name = t->name(DESC_THE);
    if (own)
    {
        const bool blast = dce_blast_trap_at(p);
        dce_forget_blast_trap(p);
        t->destroy();
        item_def kit = dce_make_trap_kit(1);
        if (blast)
        {
            kit.props["dce_trap_blast"] = true;
            kit.props["dce_name"] = "blast charge";
            kit.props["dce_stack_key"] = "blast";
        }
        if (!dce_merge_into_pack(kit, false) && !move_item_to_inv(kit, true))
            copy_item_to_grid(kit, you.pos());
        mprf("You pick up %s.", name.c_str());
        return true;
    }
    if (dce_check("trap_handling", diff, 0, ctx, true))
    {
        const bool intact = dce_pskill_rank("trap_handling") >= 5
            && (t->type == TRAP_NET
#if TAG_MAJOR_VERSION == 34
                || t->type == TRAP_SPEAR || t->type == TRAP_BOLT
#endif
               );
        t->destroy();
        if (intact)
        {
            item_def kit = dce_make_trap_kit(1);
            if (!dce_merge_into_pack(kit, true) && !move_item_to_inv(kit, true))
                copy_item_to_grid(kit, you.pos());
            mprf("You disarm %s and recover it intact as a trap kit.", name.c_str());
        }
        else
        {
            dce_add_material("scrap", 1);
            mprf("You disarm %s and pocket a piece of scrap.", name.c_str());
        }
        dsys_award("disarm", name);
    }
    else
    {
        mprf("You fumble %s, and it goes off!", name.c_str());
        t->trigger(you);
    }
    return true;
}

static spret _detonate()
{
    if (!dce_detonate_remote_charges())
    {
        mpr("You have no remote charges in sight.");
        return spret::abort;
    }
    return spret::success;
}

/// A device's current state: changed state on the level, else as built.
static string _device(const coord_def &p)
{
    const string k = make_stringf("%d,%d", p.x, p.y);
    if (env.properties.exists("dce_devices")
        && env.properties["dce_devices"].get_table().exists(k))
    {
        return env.properties["dce_devices"].get_table()[k].get_string();
    }
    return env.markers.property_at(p, MAT_ANY, "dce_device");
}

/// What an Engineering repair or Electronics bypass can work on beside you.
static bool _device_adjacent(const string &want, coord_def &where)
{
    for (adjacent_iterator ai(you.pos()); ai; ++ai)
    {
        const string dev = _device(*ai);
        if (want == "repair" && (env.grid(*ai) == DNGN_BROKEN_DOOR
                                 || dev == "broken_terminal"
                                 || dev == "broken_machine"))
        {
            where = *ai;
            return true;
        }
        if (want == "bypass" && (dev == "electric_lock"
                                 && env.grid(*ai) == DNGN_SEALED_DOOR
                                 || dev == "active_terminal"))
        {
            where = *ai;
            return true;
        }
    }
    return false;
}

static void _set_device(const coord_def &p, const string &state)
{
    map_marker *mk = env.markers.find(p, MAT_ANY);
    if (mk && mk->get_type() == MAT_LUA_MARKER)
    {
        // Lua markers keep their properties; record the new state on the
        // level instead.
    }
    env.properties["dce_devices"].get_table()[make_stringf("%d,%d", p.x, p.y)]
        = state;
}

/// A repaired device does its job again.
static void dce_device_repaired(const coord_def &p)
{
    const string dev = _device(p);
    if (dev == "broken_terminal")
    {
        mpr("The terminal flickers on: a facility floor plan, with the "
            "security doors marked.");
        magic_mapping(GDM, 100, true, true, true, false, false, p);
        env.properties["dce_devices"].get_table()[
            make_stringf("%d,%d", p.x, p.y)] = "active_terminal";
    }
    else if (dev == "broken_machine")
    {
        mgen_data mg(MONS_SCRAP_DRONE, BEH_FRIENDLY, p, MHITYOU, MG_FORCE_PLACE);
        monster *d = create_monster(mg);
        if (d)
        {
            d->flags |= MF_NO_REWARD;
            d->props["dce_pet"] = true;
            d->props["dce_pet_level"] = 1;
            d->props["dce_pet_xp"] = 0;
            d->props["dce_machine"] = true;
            d->mname = "Rivet";
            mprf(MSGCH_FRIEND_ACTION, "The drone shudders, spins up its rotors "
                 "and imprints on you. Rivet, your mechanical companion, is "
                 "online.");
            dsys_award("bonded", "Rivet");
        }
    }
}

/// A bypassed lock or terminal stops enforcing anything.
static void dce_device_bypassed(const coord_def &p)
{
    // Every machine on this map's security network stands down.
    int off = 0;
    for (monster_iterator mi; mi; ++mi)
        if (mi->type == MONS_SENTRY_TURRET && mi->attitude == ATT_HOSTILE
            && !mi->props.exists("dce_boss_rank"))
        {
            mi->attitude = ATT_GOOD_NEUTRAL;
            mi->behaviour = BEH_WANDER;
            mi->foe = MHITNOT;
            mons_att_changed(*mi);
            ++off;
        }
    if (_device(p) == "active_terminal")
    {
        for (rectangle_iterator ri(1); ri; ++ri)
            if (env.grid(*ri) == DNGN_SEALED_DOOR
                && _device(*ri) == "electric_lock")
            {
                dungeon_terrain_changed(*ri, DNGN_CLOSED_DOOR);
            }
        mpr("You find the admin menu. Every lock on the network releases.");
    }
    if (off)
        mprf("%d sentry turret%s power%s down.", off, off == 1 ? "" : "s",
             off == 1 ? "s" : "");
}

static spret _repair()
{
    coord_def p;
    if (!_device_adjacent("repair", p))
    {
        mpr("There's nothing broken beside you that you could repair.");
        return spret::abort;
    }
    if (dce_material("scrap") < 2)
    {
        mpr("A repair needs two pieces of scrap.");
        return spret::abort;
    }
    const string ctx = make_stringf("repair:%d,%d", p.x, p.y);
    if (dce_check_blocked(ctx, "engineering"))
    {
        mpr("You already failed this repair, and nothing has changed.");
        return spret::abort;
    }
    you.time_taken = div_rand_round(30 * player_speed(), BASELINE_DELAY);
    if (dce_check("engineering", DIFF_STANDARD, 0, ctx, true))
    {
        dce_add_material("scrap", -2);
        if (env.grid(p) == DNGN_BROKEN_DOOR)
        {
            dungeon_terrain_changed(p, DNGN_CLOSED_DOOR);
            mpr("You rehang the door. It closes and holds again.");
        }
        else
        {
            dce_device_repaired(p);
            if (_device(p) == "broken_machine")
                _set_device(p, "repaired");
        }
        dsys_award("repair", ctx);
    }
    else
    {
        dce_add_material("scrap", -1);
        mpr("The repair doesn't take. You lose a piece of scrap.");
    }
    return spret::success;
}

static spret _bypass()
{
    coord_def p;
    if (!_device_adjacent("bypass", p))
    {
        mpr("There's no electrical lock or device beside you.");
        return spret::abort;
    }
    const string ctx = make_stringf("bypass:%d,%d", p.x, p.y);
    if (dce_check_blocked(ctx, "electronics"))
    {
        mpr("You already tried this bypass, and nothing has changed.");
        return spret::abort;
    }
    you.time_taken = div_rand_round(30 * player_speed(), BASELINE_DELAY);
    if (dce_check("electronics", DIFF_DIFFICULT, 0, ctx, true))
    {
        if (env.grid(p) == DNGN_SEALED_DOOR)
        {
            dungeon_terrain_changed(p, DNGN_CLOSED_DOOR);
            mpr("The lock clicks dead. The door is just a door now.");
        }
        const bool terminal = _device(p) == "active_terminal";
        dce_device_bypassed(p);
        _set_device(p, terminal ? "admin_terminal" : "bypassed");
        dsys_award("bypass", ctx);
    }
    else
        mpr("The circuit fights back; the lock stays live.");
    return spret::success;
}

/// An adjacent hostile machine can be shut down with an Electronics bypass.
bool dce_bypass_machine(monster &m)
{
    if (!m.props.exists("dce_machine") || !adjacent(m.pos(), you.pos()))
        return false;
    const string ctx = make_stringf("bypass:m%d", (int)m.mid);
    if (dce_check_blocked(ctx, "electronics"))
    {
        mpr("You already tried, and nothing has changed.");
        return false;
    }
    you.time_taken = div_rand_round(30 * player_speed(), BASELINE_DELAY);
    you.turn_is_over = true;
    if (dce_check("electronics", DIFF_DIFFICULT, 0, ctx, true))
    {
        mprf("You find the service panel on %s and pull its power.",
             m.name(DESC_THE).c_str());
        dsys_note_cause(m, "ingenuity");
        m.flags |= MF_NO_REWARD;
        monster_die(m, KILL_YOU, NON_ITEM);
        return true;
    }
    mprf("%s's panel sparks; it keeps working.", m.name(DESC_THE).c_str());
    return true;
}

// ---------------------------------------------------------------------------
// Turn upkeep
// ---------------------------------------------------------------------------

/// Track which creatures closed in this turn (Braced Thrust) and keep
/// distracted creatures watching the performer.
void dce_actions_turn()
{
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
    {
        const int d = grid_distance(mi->pos(), you.pos());
        if (mi->props.exists("dce_last_dist")
            && d < mi->props["dce_last_dist"].get_int())
        {
            mi->props[APPROACH_KEY] = you.num_turns;
        }
        mi->props["dce_last_dist"] = d;
        if (mi->props.exists(DISTRACT_KEY))
        {
            if (mi->props[DISTRACT_KEY].get_int() <= you.elapsed_time)
                mi->props.erase(DISTRACT_KEY);
            else
            {
                mi->foe = MHITNOT;
                mi->behaviour = BEH_WANDER;
                mi->target = mi->props["dce_distract_pos"].get_coord();
            }
        }
    }
}

bool dce_distracted(const monster &m)
{
    return m.props.exists(DISTRACT_KEY)
           && m.props[DISTRACT_KEY].get_int() > you.elapsed_time;
}

// ---------------------------------------------------------------------------
// The ability list
// ---------------------------------------------------------------------------

bool dce_has_ability(ability_type a, bool include_unusable)
{
    if (!dce_use_based_skills())
        return false;
    switch (a)
    {
    case ABIL_DCE_TALK:
        return true;
    case ABIL_DCE_FIELD_TREATMENT:
        return dce_supply_count("dressing") > 0 || include_unusable;
    case ABIL_DCE_DISTRACT:
        return dce_skill_discovered("performance");
    case ABIL_DCE_ENCOURAGE:
        return _milestone("performance");
    case ABIL_DCE_BREAK_FREE:
        return _milestone("athletics")
               && (include_unusable || you.attribute[ATTR_HELD]
                   || you.is_constricted());
    case ABIL_DCE_DETONATE:
        return _milestone("explosives");
    case ABIL_DCE_STUNNING_STRIKE:
        return _milestone("Unarmed Combat");
    case ABIL_DCE_BRACED_THRUST:
        return _milestone("Polearms");
    case ABIL_DCE_SHIELD_BASH:
        return _milestone("Shields");
    case ABIL_DCE_FEINT:
        return _milestone("deception");
    case ABIL_DCE_DEMORALIZE:
        return _milestone("intimidation");
    case ABIL_DCE_READ_INTENT:
        return _milestone("conversation");
    // Anyone can try their hands on a device beside them; the skill is
    // discovered by trying.
    case ABIL_DCE_REPAIR:
    {
        coord_def p;
        return dce_skill_discovered("engineering") || _device_adjacent("repair", p);
    }
    case ABIL_DCE_BYPASS:
    {
        coord_def p;
        return dce_skill_discovered("electronics") || _device_adjacent("bypass", p);
    }
    default:
        return false;
    }
}

spret dce_use_ability(ability_type a)
{
    switch (a)
    {
    case ABIL_DCE_TALK:
        return dce_talk() ? spret::success : spret::abort;
    case ABIL_DCE_FIELD_TREATMENT:
        return dce_field_treatment() ? spret::success : spret::abort;
    case ABIL_DCE_DISTRACT:          return _distract();
    case ABIL_DCE_ENCOURAGE:         return _encourage();
    case ABIL_DCE_BREAK_FREE:        return _break_free();
    case ABIL_DCE_DETONATE:          return _detonate();
    case ABIL_DCE_STUNNING_STRIKE:   return _stunning_strike();
    case ABIL_DCE_BRACED_THRUST:     return _braced_thrust();
    case ABIL_DCE_SHIELD_BASH:       return _shield_bash();
    case ABIL_DCE_FEINT:             return _feint();
    case ABIL_DCE_DEMORALIZE:        return _demoralize();
    case ABIL_DCE_READ_INTENT:       return _read_intent();
    case ABIL_DCE_REPAIR:            return _repair();
    case ABIL_DCE_BYPASS:            return _bypass();
    default:                         return spret::abort;
    }
}

/// Athletics and Strength: holding your ground against being knocked back.
bool dce_resist_displacement()
{
    if (!dce_use_based_skills())
        return false;
    const int pct = 3 * (dce_attr_effective(DCE_STR) - 10)
                    + 4 * dce_pskill("athletics");
    if (pct > 0 && x_chance_in_y(min(pct, 95), 100))
    {
        mpr("You plant your feet and hold your ground.");
        return true;
    }
    return false;
}
