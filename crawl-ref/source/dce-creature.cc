/**
 * @file
 * @brief Floor 1 inhabitants as individual profiles.
 *
 * Each creature generated on Floor 1 gets the fixed level, health, defences,
 * willpower, speed, damage bound and experience of its profile. The values
 * are stored on the individual (props, exp, hit dice), not on the native
 * species, so the same species elsewhere keeps its native data. Native
 * movement, AI, hit rolls, resistances and death handling stay in charge.
 *
 * Specials replace the native spells of the few creatures whose own were
 * wrong for their role: they act with a cooldown counted in elapsed time,
 * and the ones with a wind-up mark their target on one action and land on
 * the next, so the crawler can see them coming and step out of the way.
 */

#include "AppHdr.h"

#include "dsystem.h"

#include "act-iter.h"
#include "attitude-change.h"
#include "beam.h"
#include "coordit.h"
#include "corpse.h"
#include "env.h"
#include "item-prop.h"
#include "items.h"
#include "makeitem.h"
#include "message.h"
#include "mgen-data.h"
#include "mon-behv.h"
#include "mon-cast.h"
#include "mon-death.h"
#include "mon-gear.h"
#include "mon-place.h"
#include "mon-util.h"
#include "monster.h"
#include "mpr.h"
#include "player.h"
#include "player-stats.h"
#include "spl-util.h"
#include "stringutil.h"
#include "terrain.h"
#include "view.h"
#include "viewchar.h"

#define PROF_KEY    "dce_prof"
#define AC_KEY      "dce_ac"
#define EV_KEY      "dce_ev"
#define WL_KEY      "dce_wl"
#define DMG_KEY     "dce_dmg"
#define ATK_KEY     "dce_atk"
#define CON_KEY     "dce_con"
#define CD_KEY      "dce_cd"          // ability -> elapsed aut when ready
#define WIND_KEY    "dce_wind"        // ability being wound up
#define WIND_TGT    "dce_wind_tgt"
#define WIND_AT     "dce_wind_at"
#define HEAL_AT     "dce_heal_at"
#define RAISED_KEY  "dce_raised_by"   // mid of the acolyte that raised it
#define REMAINS_KEY "dce_zombie_remains"

namespace
{
struct creature_profile
{
    monster_type mt;
    const char *id;
    int level, hp, con, ac, ev, wl, aut, dmg, xp;
    attack_type attack;     // used when the native body lists no attack
    bool own_specials;      // native spells replaced by the specials below
};

// Spec 07 profiles. aut 0: stationary (native speed kept).
const creature_profile profiles[] =
{
    // Warrens
    { MONS_GOBLIN,          "goblin",          1,  9, 3, 1,  7, 10, 10, 4,  4, AT_HIT,  false },
    { MONS_HOBGOBLIN,       "hobgoblin guard", 3, 20, 6, 3,  6, 14, 12, 7, 12, AT_HIT,  false },
    { MONS_GNOLL,           "gnoll",           2, 13, 4, 1,  8, 12, 10, 5,  7, AT_HIT,  false },
    { MONS_GNOLL_SERGEANT,  "gnoll sergeant",  3, 19, 6, 3,  7, 18, 12, 7, 14, AT_HIT,  false },
    { MONS_GNOLL_BOUDA,     "gnoll shaman",    3, 15, 4, 1,  8, 20, 10, 4, 13, AT_HIT,  false },
    { MONS_KOBOLD,          "kobold",          1,  8, 3, 0, 10, 10,  9, 3,  4, AT_HIT,  false },
    { MONS_KOBOLD_BRIGAND,  "kobold brigand",  3, 16, 4, 1, 12, 14, 10, 5, 12, AT_HIT,  false },
    // Burrows
    { MONS_RAT,             "rat",             1,  6, 2, 0, 10,  4,  8, 3,  3, AT_BITE, false },
    { MONS_JACKAL,          "jackal",          2, 13, 4, 1,  9,  8,  8, 5,  7, AT_BITE, false },
    { MONS_KOMODO_DRAGON,   "komodo dragon",   3, 15, 5, 1,  9, 10, 10, 5, 12, AT_BITE, false },
    { MONS_BOULDER_BEETLE,  "broodplate guardian", 4, 24, 7, 5, 5, 6, 12, 7, 22, AT_BITE, false },
    { MONS_BOMBARDIER_BEETLE, "latch beetle",  2,  9, 3, 2,  9,  3, 10, 3,  7, AT_BITE, false },
    // Grotto
    { MONS_ENDOPLASM,       "slime",           1,  8, 3, 0,  5,  0, 12, 4,  4, AT_HIT,  false },
    { MONS_WANDERING_MUSHROOM, "wandering mushroom", 2, 12, 4, 1, 5, 6, 12, 4, 7, AT_HIT, false },
    { MONS_BURSTSHROOM,     "burstshroom",     3, 17, 5, 2,  4, 10,  0, 4, 12, AT_HIT,  false },
    { MONS_OKLOB_SAPLING,   "mycelial heart",  3, 20, 6, 2,  0,  0,  0, 0, 10, AT_NONE, true },
    { MONS_THORN_HUNTER,    "thornwalker",     3, 18, 5, 2,  6,  8, 12, 5, 12, AT_HIT,  false },
    // Bone Yard
    { MONS_ZOMBIE,          "zombie",          2, 14, 5, 2,  4,  0, 14, 6,  7, AT_HIT,  false },
    { MONS_WIGHT,           "wight",           3, 16, 4, 2,  7, 16, 10, 5, 12, AT_HIT,  false },
    { MONS_SOUL_WISP,       "soul wisp",       2,  9, 2, 0, 12, 12, 10, 3,  8, AT_HIT,  false },
    { MONS_BURIAL_ACOLYTE,  "burial acolyte",  3, 16, 4, 1,  7, 22, 10, 4, 13, AT_HIT,  true },
    // Drains
    { MONS_RIVER_RAT,       "river rat",       1,  8, 3, 0, 10,  5,  9, 4,  4, AT_BITE, false },
    { MONS_BULLFROG,        "bullfrog",        2, 14, 4, 1,  8,  8, 10, 5,  8, AT_BITE, false },
    { MONS_ELECTRIC_EEL,    "electric eel",    3, 13, 4, 0,  8,  8, 10, 3, 13, AT_BITE, true },
    { MONS_GOLDEN_EYE,      "floatspite",      3, 10, 3, 0, 12, 14, 10, 2, 11, AT_HIT,  false },
    // Industrial
    { MONS_SCRAP_DRONE,     "scrap drone",     1,  9, 3, 2,  8,  0, 10, 4,  5, AT_HIT,  true },
    { MONS_SENTRY_TURRET,   "sentry drone",    2, 12, 4, 5,  6,  0,  0, 3,  8, AT_HIT,  true },
    { MONS_SHREDDER_BOT,    "shredder bot",    3, 22, 6, 4,  6,  0, 12, 7, 15, AT_HIT,  false },
    { MONS_MUTANT_HULK,     "ruinback",        4, 26, 7, 3,  6, 12, 13, 8, 23, AT_HIT,  false },
};

const creature_profile *_profile_for(monster_type mt)
{
    for (const creature_profile &p : profiles)
        if (p.mt == mt)
            return &p;
    return nullptr;
}

const creature_profile *_profile_of(const monster &m)
{
    if (!m.props.exists(PROF_KEY))
        return nullptr;
    return _profile_for(m.type);
}

int _now()
{
    return you.elapsed_time;
}

bool _ready(const monster &m, const string &ability)
{
    if (!m.props.exists(CD_KEY))
        return true;
    const CrawlHashTable &cd = m.props[CD_KEY].get_table();
    return !cd.exists(ability) || cd[ability].get_int() <= _now();
}

void _start_cooldown(monster &m, const string &ability, int aut)
{
    m.props[CD_KEY].get_table()[ability] = _now() + aut;
}

// An ordinary +0 weapon of the given kind, replacing whatever it carried.
void _arm(monster &m, weapon_type w)
{
    for (mon_inv_type slot : { MSLOT_WEAPON, MSLOT_ALT_WEAPON })
    {
        const int idx = m.inv[slot];
        if (idx != NON_ITEM)
        {
            m.inv[slot] = NON_ITEM;
            destroy_item(idx);
        }
    }
    item_def it;
    it.base_type = OBJ_WEAPONS;
    it.sub_type  = w;
    it.quantity  = 1;
    it.plus      = 0;
    it.brand     = SPWPN_NORMAL;
    item_colour(it);
    give_specific_item(&m, it);
}

void _disarm(monster &m)
{
    for (mon_inv_type slot : { MSLOT_WEAPON, MSLOT_ALT_WEAPON, MSLOT_MISSILE })
    {
        const int idx = m.inv[slot];
        if (idx != NON_ITEM)
        {
            m.inv[slot] = NON_ITEM;
            destroy_item(idx);
        }
    }
}

void _gear(monster &m)
{
    // Profile AC is the creature's whole armour: no extra worn body armour.
    const int body = m.inv[MSLOT_ARMOUR];
    if (body != NON_ITEM)
    {
        m.inv[MSLOT_ARMOUR] = NON_ITEM;
        destroy_item(body);
    }
    switch (m.type)
    {
    case MONS_GOBLIN:
        _arm(m, x_chance_in_y(9, 10) ? WPN_CLUB : WPN_DAGGER);
        break;
    case MONS_GNOLL:
        _arm(m, x_chance_in_y(7, 10) ? WPN_CLUB : WPN_SPEAR);
        break;
    case MONS_HOBGOBLIN:
        _arm(m, WPN_CLUB);
        break;
    case MONS_GNOLL_SERGEANT:
        _arm(m, WPN_SPEAR);
        break;
    case MONS_GNOLL_BOUDA:
    case MONS_BURIAL_ACOLYTE:
        _arm(m, WPN_QUARTERSTAFF);
        break;
    case MONS_KOBOLD:
    case MONS_KOBOLD_BRIGAND:
    {
        // Keep a brigand's sling; the hand weapon is a knife.
        const int sling = m.type == MONS_KOBOLD_BRIGAND ? m.inv[MSLOT_ALT_WEAPON]
                                                        : NON_ITEM;
        if (sling != NON_ITEM)
            m.inv[MSLOT_ALT_WEAPON] = NON_ITEM;
        _arm(m, WPN_DAGGER);
        if (sling != NON_ITEM)
            m.inv[MSLOT_ALT_WEAPON] = sling;
        break;
    }
    case MONS_SENTRY_TURRET:
        // A camera on a post: its only shot is the one it lines up.
        _disarm(m);
        break;
    default:
        break;
    }
}

int _native_speed(int aut)
{
    // Native speed s means one action per 100/s aut.
    return max(1, (100 + aut / 2) / aut);
}

bool _fungal(const monster &m)
{
    return get_mon_shape(m) == MON_SHAPE_FUNGUS
           || m.type == MONS_WANDERING_MUSHROOM || m.type == MONS_BURSTSHROOM;
}

// Can the actor at 'src' strike 'dst' within 'range' in a clear line?
bool _clear_shot(const monster &m, const coord_def &dst, int range)
{
    return grid_distance(m.pos(), dst) <= range && m.see_cell_no_trans(dst);
}

actor *_visible_foe(const monster &m, int range)
{
    if (m.friendly() || m.neutral() || m.asleep() || m.confused())
        return nullptr;
    actor *foe = m.get_foe();
    if (!foe || !foe->alive() || !m.can_see(*foe)
        || !_clear_shot(m, foe->pos(), range))
    {
        return nullptr;
    }
    return foe;
}

// Test trace (playtest probes): specials alongside the hits and misses.
void _trace(const monster &m, const string &what)
{
    if (you.props.exists("dce_trace"))
    {
        you.props["dce_trace_log"].get_vector().push_back(make_stringf(
            "%d|%s|special:%s|0", you.elapsed_time,
            m.name(DESC_PLAIN, true).c_str(), what.c_str()));
    }
}

void _note(const monster &m, const string &trait)
{
    if (you.can_see(m))
        dce_learn_species(m, trait, false);
}

// ---------------------------------------------------------------------------
// Specials
// ---------------------------------------------------------------------------

// Electric eel, "Public Utility": a short electrical bolt from the water.
bool _public_utility(monster &m)
{
    actor *foe = _visible_foe(m, 4);
    if (!foe || !_ready(m, "utility"))
        return false;
    bolt b = mons_spell_beam(&m, SPELL_ELECTRICAL_BOLT, 12 * m.get_hit_dice());
    b.source  = m.pos();
    b.target  = foe->pos();
    b.range   = 4;
    b.damage  = dice_def(1, 6);
    b.source_id = m.mid;
    b.set_agent(&m);
    if (you.can_see(m))
    {
        mprf("%s discharges a crackling bolt through the water!",
             uppercase_first(m.name(DESC_THE)).c_str());
    }
    _start_cooldown(m, "utility", 40);
    _trace(m, "public utility");
    b.fire();
    _note(m, "Public Utility: electric bolt, range 4, recharges in 40 aut");
    return true;
}

// Mycelial Heart: mends the fungi linked to it. No attack.
void _heart_tick(monster &m)
{
    const int due = m.props.exists(HEAL_AT) ? m.props[HEAL_AT].get_int() : 0;
    if (_now() < due)
        return;
    bool engaged = you.see_cell(m.pos());
    vector<monster *> hurt;
    for (monster_near_iterator mi(m.pos(), LOS_NO_TRANS); mi; ++mi)
    {
        if (*mi == &m || !_fungal(**mi) || mi->attitude != m.attitude
            || grid_distance(mi->pos(), m.pos()) > 4)
        {
            continue;
        }
        if (!mi->asleep() && mi->foe != MHITNOT)
            engaged = true;
        if (mi->hit_points < mi->max_hit_points)
            hurt.push_back(*mi);
    }
    if (!engaged)
        return;
    m.props[HEAL_AT] = _now() + 50;
    sort(hurt.begin(), hurt.end(), [&](const monster *a, const monster *b)
    {
        const int da = grid_distance(a->pos(), m.pos());
        const int db = grid_distance(b->pos(), m.pos());
        return da != db ? da < db : a->mid < b->mid;
    });
    if (hurt.size() > 2)
        hurt.resize(2);
    for (monster *h : hurt)
    {
        h->heal(2);
        if (you.can_see(*h))
        {
            mprf("Pale threads pulse from %s into %s.", m.name(DESC_THE).c_str(),
                 h->name(DESC_THE).c_str());
            _note(m, "mends nearby fungi (2 health each, every 50 aut)");
        }
    }
}

// Sentry drone, "Photographic Evidence": lines up a shot, then takes it.
bool _photo_commit(monster &m)
{
    actor *foe = _visible_foe(m, 5);
    if (!foe || !_ready(m, "photo"))
        return false;
    m.props[WIND_KEY] = "Photographic Evidence";
    m.props[WIND_TGT] = foe->pos();
    m.props[WIND_AT]  = _now();
    _start_cooldown(m, "photo", 50);
    _trace(m, "photo wind-up");
    if (you.can_see(m))
    {
        mprf(MSGCH_WARN, "%s's lens whirs and locks onto %s!",
             uppercase_first(m.name(DESC_THE)).c_str(),
             foe->is_player() ? "you" : foe->name(DESC_THE).c_str());
    }
    _note(m, "Photographic Evidence: marks a tile, fires next action (range 5)");
    return true;
}

void _photo_land(monster &m, const coord_def &tgt)
{
    if (!_clear_shot(m, tgt, 5))
    {
        simple_monster_message(m, " loses its shot.");
        return;
    }
    bolt b;
    b.set_agent(&m);
    b.source_id = m.mid;
    b.source  = m.pos();
    b.target  = tgt;
    b.range   = 5;
    b.name    = "flash of evidence";
    b.flavour = BEAM_MISSILE;
    b.colour  = WHITE;
    b.glyph   = dchar_glyph(DCHAR_FIRED_BOLT);
    b.damage  = dice_def(1, 6);
    b.hit     = 18 + m.get_hit_dice();
    b.pierce  = false;
    b.aimed_at_spot = true;
    _trace(m, "photo lands");
    if (you.can_see(m))
        mprf("%s takes the picture.", uppercase_first(m.name(DESC_THE)).c_str());
    b.fire();
}

item_def *_remains_near(const monster &m)
{
    item_def *best = nullptr;
    int bestd = 99;
    for (radius_iterator ri(m.pos(), 4, C_SQUARE, LOS_NO_TRANS); ri; ++ri)
    {
        if (!m.see_cell_no_trans(*ri) || actor_at(*ri))
            continue;
        for (stack_iterator si(*ri); si; ++si)
        {
            if (si->base_type == OBJ_CORPSES && si->props.exists(REMAINS_KEY)
                && grid_distance(*ri, m.pos()) < bestd)
            {
                best = &*si;
                bestd = grid_distance(*ri, m.pos());
            }
        }
    }
    return best;
}

bool _has_raised(const monster &m)
{
    for (monster_iterator mi; mi; ++mi)
        if (mi->props.exists(RAISED_KEY) && mi->props[RAISED_KEY].get_int() == (int)m.mid)
            return true;
    return false;
}

// Burial acolyte, "Return to Work": sets a fallen zombie back on its feet.
bool _raise_commit(monster &m)
{
    if (m.friendly() || m.neutral() || m.asleep() || m.foe == MHITNOT
        || !_ready(m, "raise") || _has_raised(m))
    {
        return false;
    }
    item_def *body = _remains_near(m);
    if (!body)
        return false;
    m.props[WIND_KEY] = "Return to Work";
    m.props[WIND_TGT] = body->pos;
    m.props[WIND_AT]  = _now();
    _start_cooldown(m, "raise", 100);
    _trace(m, "raise wind-up");
    if (you.can_see(m))
    {
        mprf(MSGCH_WARN, "%s begins chanting over %s.",
             uppercase_first(m.name(DESC_THE)).c_str(), body->name(DESC_THE).c_str());
    }
    _note(m, "Return to Work: raises a fallen zombie after one action (range 4)");
    return true;
}

void _raise_land(monster &m, const coord_def &where)
{
    item_def *body = nullptr;
    for (stack_iterator si(where); si; ++si)
        if (si->base_type == OBJ_CORPSES && si->props.exists(REMAINS_KEY))
            body = &*si;
    if (!body || actor_at(where))
    {
        simple_monster_message(m, "'s chant finds nothing to raise.");
        return;
    }
    const int orig_hp = body->props[REMAINS_KEY].get_int();
    monster_type base = body->mon_type;
    if (invalid_monster_type(base) || !mons_class_can_be_zombified(base))
        base = MONS_HUMAN;
    destroy_item(body->index());
    mgen_data mg(MONS_ZOMBIE, m.friendly() ? BEH_FRIENDLY : BEH_HOSTILE,
                 where, m.foe);
    mg.base_type = base;
    mg.flags |= MG_FORCE_PLACE;
    monster *z = create_monster(mg);
    if (!z)
        return;
    z->props[RAISED_KEY] = (int)m.mid;
    z->max_hit_points = z->hit_points = max(1, orig_hp / 2);
    z->flags |= MF_NO_REWARD;
    z->exp = 0;
    _trace(m, "raise lands");
    if (you.can_see(*z))
        mprf("%s lurches back to work.", uppercase_first(z->name(DESC_THE)).c_str());
}

// Burial acolyte, "Estate Tax": Terminal Stupidity, Int -3 for 150 aut.
bool _estate_tax(monster &m)
{
    if (!_ready(m, "tax") || _remains_near(m))
        return false;
    actor *foe = _visible_foe(m, 4);
    if (!foe || !foe->is_player())
        return false;
    _start_cooldown(m, "tax", 100);
    _trace(m, "estate tax");
    if (you.can_see(m))
    {
        mprf("%s reads out an itemised bill for your soul.",
             uppercase_first(m.name(DESC_THE)).c_str());
    }
    _note(m, "Estate Tax: willpower check or Int -3 for 150 aut (range 4)");
    if (you.check_willpower(&m, 12 * m.get_hit_dice()) > 0)
    {
        _trace(m, "estate tax resisted");
        mpr("You refuse to pay.");
        return true;
    }
    dce_attr_add_temporary(DCE_INT, -3, 150, "estate_tax");
    calc_mp();
    mprf(MSGCH_WARN, "<cyan>Terminal Stupidity!</cyan> Your thoughts are "
         "taxed (Int -3 for 150 aut).");
    return true;
}
}

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

void dce_creature_profile(monster &m, const level_id &place, bool summoned)
{
    if (summoned || m.props.exists(PROF_KEY) || !dce_world_game()
        || dce_floor_of(place) != 1)
    {
        return;
    }
    const creature_profile *p = _profile_for(m.type);
    if (!p)
        return;
    m.props[PROF_KEY] = p->id;
    m.set_hit_dice(p->level);
    m.max_hit_points = m.hit_points = p->hp;
    m.props[AC_KEY]  = p->ac;
    m.props[EV_KEY]  = p->ev;
    m.props[WL_KEY]  = p->wl;
    m.props[DMG_KEY] = p->dmg;
    m.props[ATK_KEY] = (int)p->attack;
    m.props[CON_KEY] = p->con;
    if (p->aut)
        m.speed = _native_speed(p->aut);
    m.exp = p->xp;
    if (p->own_specials)
    {
        m.spells.clear();
        m.props[CUSTOM_SPELLS_KEY] = true;
    }
    _gear(m);
}

bool dce_creature_profiled(const monster &m)
{
    return m.props.exists(PROF_KEY);
}

bool dce_creature_base_ac(const monster &m, int &ac)
{
    if (!m.props.exists(AC_KEY))
        return false;
    ac = m.props[AC_KEY].get_int();
    return true;
}

bool dce_creature_base_ev(const monster &m, int &ev)
{
    if (!m.props.exists(EV_KEY))
        return false;
    ev = m.props[EV_KEY].get_int();
    return true;
}

bool dce_creature_base_wl(const monster &m, int &wl)
{
    if (!m.props.exists(WL_KEY))
        return false;
    wl = m.props[WL_KEY].get_int();
    return true;
}

/// The profile's bound on one ordinary attack (-1: native).
int dce_creature_damage(const monster &m)
{
    return m.props.exists(DMG_KEY) ? m.props[DMG_KEY].get_int() : -1;
}

/// Adjust a native attack definition to the profile: one attack, bounded.
void dce_creature_attack(const monster &m, int attk_number, mon_attack_def &attk)
{
    if (!m.props.exists(DMG_KEY))
        return;
    const int d = m.props[DMG_KEY].get_int();
    if (attk_number > 0 || d <= 0)
    {
        attk = { AT_NONE, AF_PLAIN, 0 };
        return;
    }
    if (attk.type == AT_NONE)
        attk = { (attack_type)m.props[ATK_KEY].get_int(), AF_PLAIN, d };
    else
        attk.damage = d;
}

/// One action of a profiled creature; true if it used the action.
bool dce_creature_act(monster &m)
{
    const creature_profile *p = _profile_of(m);
    if (!p || m.asleep() || m.paralysed() || m.petrified())
        return false;

    if (m.props.exists(WIND_KEY))
    {
        const string what = m.props[WIND_KEY].get_string();
        const coord_def tgt = m.props[WIND_TGT].get_coord();
        const int at = m.props[WIND_AT].get_int();
        m.props.erase(WIND_KEY);
        m.props.erase(WIND_TGT);
        m.props.erase(WIND_AT);
        // Held up too long (stunned, slowed to a crawl): the moment passed.
        if (_now() - at > 30)
        {
            _trace(m, "wind-up lapsed");
            return false;
        }
        if (what == "Photographic Evidence")
            _photo_land(m, tgt);
        else if (what == "Return to Work")
            _raise_land(m, tgt);
        m.lose_energy(EUT_SPELL);
        return true;
    }

    bool acted = false;
    switch (m.type)
    {
    case MONS_ELECTRIC_EEL:
        acted = _public_utility(m);
        break;
    case MONS_SENTRY_TURRET:
        acted = _photo_commit(m);
        break;
    case MONS_BURIAL_ACOLYTE:
        acted = _raise_commit(m) || _estate_tax(m);
        break;
    default:
        break;
    }
    if (acted)
        m.lose_energy(EUT_SPELL);
    return acted;
}

/// Per-turn upkeep that does not wait on a creature's own action.
void dce_creature_turn()
{
    for (monster_iterator mi; mi; ++mi)
        if (mi->type == MONS_OKLOB_SAPLING && _profile_of(**mi))
            _heart_tick(**mi);
    dce_attr_expire();
}

/// A zombie that falls leaves remains an acolyte could raise, once.
void dce_creature_died(const monster &m)
{
    if (m.type != MONS_ZOMBIE || !m.props.exists(PROF_KEY)
        || m.props.exists(RAISED_KEY) || m.is_summoned())
    {
        return;
    }
    if (!in_bounds(m.pos()) || feat_is_water(env.grid(m.pos()))
        || feat_is_lava(env.grid(m.pos())))
    {
        return;
    }
    item_def c;
    c.base_type = OBJ_CORPSES;
    c.sub_type  = CORPSE_SKELETON;
    c.mon_type  = mons_zombie_base(m);
    if (invalid_monster_type(c.mon_type))
        c.mon_type = MONS_HUMAN;
    c.orig_monnum = c.mon_type;
    c.quantity  = 1;
    c.freshness = FRESHEST_CORPSE;
    c.rnd       = 1 + random2(255);
    c.props[MONSTER_HIT_DICE] = short(m.get_experience_level());
    c.props[REMAINS_KEY] = m.max_hit_points;
    copy_item_to_grid(c, m.pos());
}

/// Inspection lines a creature's profile adds.
vector<pair<string, string>> dce_creature_lines(const monster &m)
{
    vector<pair<string, string>> out;
    const int lvl = m.get_experience_level();
    const int diff = lvl - you.experience_level;
    out.emplace_back("Level", make_stringf("%d (%s)", lvl,
        diff >= 3 ? "severe danger" : diff >= 1 ? "elevated danger"
        : diff == 0 ? "comparable" : "lower level"));
    if (m.props.exists(CON_KEY))
        out.emplace_back("Constitution", to_string(m.props[CON_KEY].get_int()));
    if (m.props.exists(WIND_KEY))
    {
        const coord_def t = m.props[WIND_TGT].get_coord();
        const coord_def rel = t - you.pos();
        out.emplace_back("Winding up", make_stringf("%s at %s; lands on its "
            "next action", m.props[WIND_KEY].get_string().c_str(),
            t == you.pos() ? "your square"
                           : make_stringf("%d,%d from you", rel.x, rel.y).c_str()));
    }
    return out;
}

/// Telegraphed tiles of visible creatures, for the interface.
vector<coord_def> dce_creature_telegraphs()
{
    vector<coord_def> out;
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (mi->props.exists(WIND_KEY) && you.can_see(**mi))
            out.push_back(mi->props[WIND_TGT].get_coord());
    return out;
}

// ---------------------------------------------------------------------------
// Spec 04 §4: ordinary physical weapon families. The existing native weapon
// types carry them (no new subtypes); unique artefacts keep their own data.
// D = base damage, A = accuracy, T = untrained aut.
struct dce_weapon_family { int wpn; int dam; int hit; int aut; };
static const dce_weapon_family _families[] =
{
    { WPN_DAGGER,       5,  3,  9 },   // utility knife
    { WPN_FALCHION,    10,  1, 12 },   // sabre
    { WPN_HAND_AXE,     9, -1, 13 },   // hatchet
    { WPN_CLUB,         8,  0, 12 },   // club
    { WPN_GREAT_MACE,  15, -2, 16 },   // sledgehammer
    { WPN_SPEAR,        8,  1, 12 },   // spear
    { WPN_QUARTERSTAFF, 8,  2, 11 },   // quarterstaff
    { WPN_SHORTBOW,     8,  1, 12 },   // bow
    { WPN_SLING,        5,  2,  9 },   // sling
    { WPN_ARBALEST,    14,  2, 15 },   // crossbow
};

bool dce_weapon_profile(int sub_type, int prop_type, int &out)
{
    if (!dce_world_game())
        return false;
    for (const auto &f : _families)
    {
        if (f.wpn != sub_type)
            continue;
        switch (prop_type)
        {
        case PWPN_DAMAGE: out = f.dam; return true;
        case PWPN_HIT:    out = f.hit; return true;
        case PWPN_SPEED:  out = f.aut; return true;
        default:          return false;
        }
    }
    return false;
}
