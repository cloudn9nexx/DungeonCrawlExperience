/**
 * @file
 * @brief Creature intelligence and social play (Specification 02).
 *
 * Intelligence, attitude, strength and level are separate. Every creature
 * has an intelligence class, a temperament and motivation, a social
 * resistance and (for people) a faction instance; the crawler builds an
 * individual relationship with each and a reputation with each faction
 * instance. Talking is a contextual menu: opening it is free, a committed
 * response costs an action, and every outcome changes game state.
 *
 * Checks: 70 + 5(attr - 10) + 6 skill - request difficulty - resistance
 * + relationship + situation, clamped 5..95 and shown as a likelihood.
 * The shape of the opinion-modified talk trial follows Cataclysm: Bright
 * Nights (npctalk.cpp, reimplemented, nothing copied).
 */

#include "AppHdr.h"

#include "dsystem.h"

#include "areas.h"

#include <functional>

#include "act-iter.h"
#include "attitude-change.h"
#include "coordit.h"
#include "directn.h"
#include "english.h"
#include "env.h"
#include "item-name.h"
#include "items.h"
#include "menu.h"
#include "message.h"
#include "mon-behv.h"
#include "mon-death.h"
#include "mon-tentacle.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "prompt.h"
#include "shopping.h"
#include "stringutil.h"
#include "terrain.h"
#include "travel.h"
#include "view.h"

// Monster props
#define SOC_KEY        "dce_soc"          // profile assigned
#define REL_KEY        "dce_rel"          // individual relationship -100..100
#define REL_EV_KEY     "dce_rel_ev"       // unique relationship events
#define FACTION_KEY    "dce_faction"      // faction instance id
#define TEMPER_KEY     "dce_temper"       // temperament word
#define MOTIVE_KEY     "dce_motive"       // principal motivation
#define ROLE_KEY       "dce_role"         // sentry, guard, merchant, leader...
#define WARY_KEY       "dce_wary"
#define HOME_KEY       "dce_home"         // territory centre
#define GUARD_KEY      "dce_guard_pos"    // guarded entrance
#define TOLL_KEY       "dce_toll"
#define WARNED_KEY     "dce_warned"       // elapsed time of the warning
#define PARLEY_KEY     "dce_parley_until"
#define SURRENDER_KEY  "dce_surrendered"
#define THREAT_KEY     "dce_threatened"
#define OFFER_KEY      "dce_offer_until"
#define CLAIM_KEY      "dce_claims"       // deception claims
#define TOLD_KEY       "dce_told"         // information topics given
#define RESOLVED_KEY   "dce_resolved"     // nonviolent XP given
#define ADJ_KEY        "dce_adjacent_turns"
#define INTENT_KEY     "dce_intent_read"
#define SEEN_KEY       "dce_observed"     // observed behaviours (inspection)
#define KIND_KEY       "dce_kind_known"   // you: per creature kind, what was seen

// Player props
#define FREP_KEY       "dce_frep"         // faction -> reputation
#define FREP_EV_KEY    "dce_frep_ev"      // "faction|event|instance"
#define PASSAGE_KEY    "dce_passage"      // faction -> passage granted
#define DEBT_KEY       "dce_debts"        // "faction|offence|n" -> gold owed
#define ACCIDENT_KEY   "dce_accidents"    // faction -> accidental harms
#define LEADER_DEAD    "dce_leader_dead"  // faction -> elapsed time
// Level props
#define REPORTS_KEY    "dce_reports"

static const int TURN = BASELINE_DELAY;

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

static bool _genus_in(const monster &m, std::initializer_list<monster_type> g)
{
    const monster_type gen = mons_genus(m.type);
    for (monster_type t : g)
        if (gen == t || m.type == t)
            return true;
    return false;
}

static bool _machine(const monster &m)
{
    return m.props.exists("dce_machine") || m.type == MONS_SENTRY_TURRET
           || m.type == MONS_SCRAP_DRONE || m.type == MONS_SHADOW_TURRET
           || (m.holiness() & MH_NONLIVING) && mons_intel(m) <= I_ANIMAL
              && !(m.holiness() & MH_UNDEAD);
}

int dce_intel_class(const monster &m)
{
    if (m.is_firewood() || mons_is_projectile(m)
        || mons_is_tentacle_or_tentacle_segment(m.type)
        || mons_intel(m) == I_BRAINLESS || _machine(m))
    {
        return DI_MINDLESS;
    }
    if (mons_intel(m) == I_ANIMAL)
    {
        if (!(m.holiness() & MH_NATURAL)
            || _genus_in(m, { MONS_WORKER_ANT, MONS_SPIDER, MONS_SCORPION,
                              MONS_KILLER_BEE, MONS_RIBBON_WORM, MONS_JELLY,
                              MONS_GIANT_COCKROACH, MONS_FIREFLY,
                              MONS_VAMPIRE_MOSQUITO }))
        {
            return DI_INSTINCTIVE;
        }
        return DI_ANIMAL;
    }
    if (_genus_in(m, { MONS_OGRE, MONS_TROLL, MONS_HILL_GIANT, MONS_ETTIN,
                       MONS_CYCLOPS, MONS_TWO_HEADED_OGRE }))
    {
        return DI_LIMITED;
    }
    if (mons_is_unique(m.type) || dce_boss_rank(m) >= 2
        || m.has_spells() && m.get_hit_dice() >= 8)
    {
        return DI_ADVANCED;
    }
    return DI_SAPIENT;
}

const char *dce_intel_name(int c)
{
    static const char *n[] = { "mindless", "instinctive", "animal",
                               "limited intelligence", "sapient",
                               "advanced intelligence" };
    return n[max(0, min(c, (int)DI_ADVANCED))];
}

static bool _speaks(const monster &m)
{
    return dce_intel_class(m) >= DI_LIMITED;
}

static bool _animal(const monster &m)
{
    return dce_intel_class(m) == DI_ANIMAL;
}

static bool _fanatical(const monster &m)
{
    return m.berserk_or_frenzied() || m.is_summoned()
           || (m.holiness() & (MH_DEMONIC | MH_UNDEAD))
              && dce_intel_class(m) < DI_SAPIENT
           || m.props.exists("dce_fanatic");
}

/// Communication possible right now (understands, can hear, not fanatical).
static bool _can_communicate(const monster &m)
{
    if (!(_speaks(m) || _animal(m)) || _fanatical(m))
        return false;
    return _animal(m) || !silenced(m.pos()) && !silenced(you.pos());
}

string dce_faction_of(const monster &m)
{
    return m.props.exists(FACTION_KEY) ? m.props[FACTION_KEY].get_string() : "";
}

static string _family(const string &faction)
{
    const size_t c = faction.find(':');
    return c == string::npos ? faction : faction.substr(0, c);
}

string dce_faction_name(const string &f)
{
    if (f.empty())
        return "";
    const string fam = _family(f);
    string place;
    const size_t c = f.rfind(':');
    if (c != string::npos && c + 1 < f.size())
        place = dce_district_display_name(f.substr(c + 1));
    if (starts_with(place, "the ") || starts_with(place, "The "))
        place = place.substr(4);
    const char *what = fam == "settlement" ? "settlement"
                     : fam == "warren"     ? "clan"
                     : fam == "raiders"    ? "raider band"
                     : fam == "machines"   ? "security network"
                                           : "group";
    return place.empty() ? string("the ") + what
                         : make_stringf("the %s %s", place.c_str(), what);
}

static string _district_key_here()
{
    const int m = dce_world_map(level_id::current());
    return m >= 0 ? dce_map_district_key(m) : level_id::current().describe();
}

/// Assign a creature's social profile: temperament, motivation, faction and
/// starting attitude for its kind and district (once).
static void _profile(monster &m)
{
    if (m.props.exists(SOC_KEY))
        return;
    m.props[SOC_KEY] = true;
    if (m.friendly() || m.is_summoned() || m.type == MONS_SAFE_ROOM_GUIDE
        || m.props.exists("dsys_arena_mon") || m.is_firewood()
        || !dce_world_game())
    {
        return;
    }
    const string here = _district_key_here();
    const string dist = dce_district_id(level_id::current());
    const int ic = dce_intel_class(m);
    string temper = "aggressive", motive = "survival", faction;
    bool wary = false, neutral = false;

    if (m.type == MONS_SETTLER || m.type == MONS_CAPTIVE_CRAWLER)
    {
        faction = "settlement:" + here;
        temper = m.type == MONS_CAPTIVE_CRAWLER ? "frightened" : "cautious";
        motive = m.type == MONS_CAPTIVE_CRAWLER ? "freedom" : "safety";
    }
    else if (_genus_in(m, { MONS_DESPERATE_CRAWLER, MONS_RAIDER_CHIEF,
                            MONS_KOBOLD_BRIGAND, MONS_MUTANT_HULK,
                            MONS_GLOWING_MUTANT })
             || dist == "raiders" && ic >= DI_LIMITED)
    {
        faction = "raiders:" + here;
        temper = "greedy";
        motive = "loot";
        if (m.type == MONS_RAIDER_CHIEF)
            m.props[ROLE_KEY] = "leader";
    }
    else if (_machine(m) && ic == DI_MINDLESS && !(m.holiness() & MH_UNDEAD))
    {
        faction = "machines:" + here;
        temper = "programmed";
        motive = "security";
    }
    else if (ic >= DI_LIMITED
             && _genus_in(m, { MONS_GOBLIN, MONS_HOBGOBLIN, MONS_KOBOLD,
                               MONS_GNOLL, MONS_ORC, MONS_OGRE }))
    {
        faction = "warren:" + here;
        temper = "territorial";
        motive = "territory";
        // A clan at home watches and warns before it fights; raiding
        // parties elsewhere don't bother.
        wary = dist == "warrens" || dist == "orchold" || dist == "hunt"
               || dist == "warcamp" || m.props.exists(GUARD_KEY);
    }
    else if (ic == DI_ANIMAL)
    {
        if (dce_is_scavenger(m))
            temper = "scavenger", motive = "food", neutral = true;
        else if (_genus_in(m, { MONS_JACKAL, MONS_HOUND, MONS_WOLF,
                                MONS_WARG, MONS_ADDER, MONS_BLACK_MAMBA,
                                MONS_ALLIGATOR }))
        {
            temper = "predatory", motive = "hunger";
        }
        else if (_genus_in(m, { MONS_BAT, MONS_BUTTERFLY }))
            temper = "timid", motive = "survival", neutral = true;
        else if (_genus_in(m, { MONS_RAT, MONS_QUOKKA, MONS_FROG, MONS_BOULDER_BEETLE,
                                MONS_HOG, MONS_YAK, MONS_ELEPHANT,
                                MONS_ENDOPLASM }))
        {
            temper = "defensive", motive = "territory", neutral = true;
        }
    }
    else if (ic <= DI_INSTINCTIVE)
        temper = ic == DI_MINDLESS ? "mindless" : "instinctive";

    if (dce_boss_rank(m))
    {
        wary = neutral = false;
        motive = "dominion";
        m.props[ROLE_KEY] = "leader";
    }
    if (m.props.exists(GUARD_KEY))
        m.props[ROLE_KEY] = "sentry";
    m.props[TEMPER_KEY] = temper;
    m.props[MOTIVE_KEY] = motive;
    if (!faction.empty())
        m.props[FACTION_KEY] = faction;

    // Reputation decides how a faction greets the crawler.
    if (!faction.empty() && m.attitude == ATT_HOSTILE)
    {
        const int rep = dce_faction_rep(faction);
        if (rep >= 25 && _family(faction) != "machines")
            wary = false, neutral = true;
        else if (rep <= -25)
            wary = neutral = false;
    }
    if (m.props.exists("dce_wounded_beast"))
        wary = true, neutral = false;
    if (m.attitude == ATT_HOSTILE && (wary || neutral))
    {
        m.attitude = ATT_GOOD_NEUTRAL;
        if (wary)
        {
            m.props[WARY_KEY] = true;
            if (!m.props.exists(HOME_KEY))
                m.props[HOME_KEY] = m.pos();
        }
        m.behaviour = BEH_WANDER;
        m.foe = MHITNOT;
        mons_att_changed(&m);
    }
}

void dce_social_profile(monster &m)
{
    _profile(m);
}

// ---------------------------------------------------------------------------
// Attitude
// ---------------------------------------------------------------------------

int dce_attitude(const monster &m)
{
    if (m.props.exists(SURRENDER_KEY))
        return DA_SURRENDERED;
    if (m.attitude == ATT_FRIENDLY)
        return DA_ALLIED;
    if (m.attitude == ATT_HOSTILE)
        return DA_HOSTILE;
    if (m.props.exists(WARY_KEY))
        return DA_WARY;
    // Neutral creatures become friendly once they have reason to be.
    if (m.props.exists("dce_friendly") || m.props.exists("dce_rescued")
        || dce_relationship(m) >= 25
        || !dce_faction_of(m).empty() && dce_faction_rep(dce_faction_of(m)) >= 25)
    {
        return DA_FRIENDLY;
    }
    return DA_NEUTRAL;
}

const char *dce_attitude_name(int a)
{
    static const char *n[] = { "hostile", "wary", "neutral", "friendly",
                               "allied", "surrendered" };
    return n[max(0, min(a, (int)DA_SURRENDERED))];
}

const char *dce_attitude_symbol(int a)
{
    static const char *n[] = { "!", "?", "-", "+", "*", "~" };
    return n[max(0, min(a, (int)DA_SURRENDERED))];
}

const char *dce_attitude_colour(int a)
{
    static const char *n[] = { "lightred", "yellow", "lightgrey", "green",
                               "lightgreen", "cyan" };
    return n[max(0, min(a, (int)DA_SURRENDERED))];
}

static void _make_hostile(monster &m, bool quiet = false)
{
    if (m.attitude == ATT_HOSTILE && !m.props.exists(SURRENDER_KEY))
        return;
    if (m.friendly())
        return;
    m.props.erase(WARY_KEY);
    m.props.erase(SURRENDER_KEY);
    m.props.erase(PARLEY_KEY);
    m.attitude = ATT_HOSTILE;
    m.behaviour = BEH_SEEK;
    m.foe = MHITYOU;
    mons_att_changed(&m);
    if (!quiet && you.can_see(m))
        mprf(MSGCH_WARN, "%s turns hostile!", m.name(DESC_THE).c_str());
}

static void _stand_down(monster &m, bool wary)
{
    m.attitude = ATT_GOOD_NEUTRAL;
    if (wary)
        m.props[WARY_KEY] = true;
    else
        m.props.erase(WARY_KEY);
    m.behaviour = BEH_WANDER;
    m.foe = MHITNOT;
    mons_att_changed(&m);
}

void dce_set_wary(monster &m)
{
    _stand_down(m, true);
}

// ---------------------------------------------------------------------------
// Relationships
// ---------------------------------------------------------------------------

int dce_relationship(const monster &m)
{
    return m.props.exists(REL_KEY) ? m.props[REL_KEY].get_int() : 0;
}

const char *dce_relationship_status(int r)
{
    return r <= -60 ? "enemy" : r <= -25 ? "distrusted" : r < 25 ? "unfamiliar"
         : r < 60 ? "familiar" : "trusted";
}

static int _rel_modifier(int r)
{
    return r <= -60 ? -30 : r <= -25 ? -10 : r < 25 ? 0 : r < 60 ? 10 : 20;
}

/// A unique relationship event (each key counts once per creature).
bool dce_relationship_event(monster &m, const string &key, int delta)
{
    CrawlHashTable &ev = m.props[REL_EV_KEY].get_table();
    if (ev.exists(key))
        return false;
    ev[key] = true;
    m.props[REL_KEY] = max(-100, min(100, dce_relationship(m) + delta));
    return true;
}

static bool _had_event(const monster &m, const string &key)
{
    return m.props.exists(REL_EV_KEY)
           && m.props[REL_EV_KEY].get_table().exists(key);
}

void dce_note_treated(monster &m)
{
    if (dce_relationship_event(m, "treated", 15))
    {
        if (you.can_see(m))
            mprf("%s looks at you differently now.", m.name(DESC_THE).c_str());
        dsys_award("first_aid");
    }
    if (m.props.exists("dce_wounded_beast") && m.props.exists(WARY_KEY))
    {
        _stand_down(m, false);
        m.props["dce_calmed"] = true;
        mprf("%s stops trembling and lets you near.", m.name(DESC_THE).c_str());
    }
}

// ---------------------------------------------------------------------------
// Factions
// ---------------------------------------------------------------------------

int dce_faction_rep(const string &f)
{
    if (f.empty() || !you.props.exists(FREP_KEY))
        return 0;
    const CrawlHashTable &h = you.props[FREP_KEY].get_table();
    return h.exists(f) ? h[f].get_int() : 0;
}

const char *dce_faction_tier(int r)
{
    return r <= -60 ? "Enemy" : r <= -25 ? "Hostile" : r < 25 ? "Unestablished"
         : r < 60 ? "Recognized" : "Trusted";
}

/// A faction event, once per faction per (event, instance).
bool dce_faction_event(const string &f, const string &event, int delta,
                       const string &instance)
{
    if (f.empty())
        return false;
    const string k = f + "|" + event + "|" + instance;
    CrawlHashTable &ev = you.props[FREP_EV_KEY].get_table();
    if (ev.exists(k))
        return false;
    ev[k] = true;
    const int before = dce_faction_rep(f);
    const int now = max(-100, min(100, before + delta));
    you.props[FREP_KEY].get_table()[f] = now;
    if (strcmp(dce_faction_tier(before), dce_faction_tier(now)))
    {
        mprf(delta > 0 ? MSGCH_INTRINSIC_GAIN : MSGCH_WARN,
             "Standing with %s: %s (%+d).", dce_faction_name(f).c_str(),
             dce_faction_tier(now), now);
    }
    return true;
}

vector<pair<string, string>> dce_reputation_lines()
{
    vector<pair<string, string>> out;
    if (!you.props.exists(FREP_KEY))
        return out;
    for (const auto &e : you.props[FREP_KEY].get_table())
    {
        const int r = e.second.get_int();
        out.emplace_back(dce_faction_name(e.first),
                         make_stringf("%s (%+d)", dce_faction_tier(r), r));
    }
    return out;
}

static bool _leader_recently_dead(const string &f)
{
    if (f.empty() || !you.props.exists(LEADER_DEAD))
        return false;
    const CrawlHashTable &h = you.props[LEADER_DEAD].get_table();
    return h.exists(f) && you.elapsed_time - h[f].get_int() < 300 * TURN;
}

// ---------------------------------------------------------------------------
// Resistance and the check
// ---------------------------------------------------------------------------

/// Initial social resistance, or -1 if social actions can't work at all.
int dce_social_resistance(const monster &m)
{
    if (!_can_communicate(m))
        return -1;
    if (const int r = dce_boss_rank(m))
        return min(50, 30 + 5 * r);
    const string fam = _family(dce_faction_of(m));
    const string role = m.props.exists(ROLE_KEY) ? m.props[ROLE_KEY].get_string() : "";
    if (m.type == MONS_CAPTIVE_CRAWLER)
        return 0;
    if (m.type == MONS_SETTLER)
    {
        return mons_is_fleeing(m) || m.hit_points * 2 < m.max_hit_points ? 0
             : role == "merchant" ? 5 : role == "guard" ? 25 : 10;
    }
    if (role == "guard" || m.get_hit_dice() >= 8 && _speaks(m))
        return 25;
    if (fam == "raiders")
        return m.attitude == ATT_HOSTILE ? 20 : 15;
    if (role == "sentry" || fam == "warren")
        return 15;
    if (_animal(m))
    {
        const string t = m.props.exists(TEMPER_KEY) ? m.props[TEMPER_KEY].get_string() : "";
        return t == "predatory" ? 20 : t == "scavenger" ? 15 : 10;
    }
    return 15;
}

/// Situational modifiers for a request; physical: intimidation by Strength.
int dce_social_situation(const monster &m, const string &skill, bool physical,
                         vector<string> *why)
{
    int mods = 0;
    auto add = [&](int v, const char *what)
    {
        mods += v;
        if (why)
            why->push_back(make_stringf("%+d %s", v, what));
    };
    const int rel = _rel_modifier(dce_relationship(m));
    if (rel)
        add(rel, dce_relationship_status(dce_relationship(m)));
    if (m.props.exists(OFFER_KEY) && m.props[OFFER_KEY].get_int() >= you.elapsed_time)
        add(20, "your offering");
    if (_had_event(m, "assisted") || _had_event(m, "treated")
        || _had_event(m, "rescued"))
    {
        add(15, "you helped before");
    }
    if (_leader_recently_dead(dce_faction_of(m)))
        add(20, "their leader is dead");
    const bool coop = skill == "conversation" || skill == "negotiation";
    if (skill == "intimidation" && m.hit_points * 4 < m.max_hit_points)
        add(20, "badly hurt");
    // Outnumbered: the crawler's side against theirs.
    int ours = 1, theirs = 1;
    for (monster_near_iterator mi(m.pos(), LOS_NO_TRANS); mi; ++mi)
    {
        if (*mi == &m || mi->is_firewood())
            continue;
        if (mi->friendly())
            ++ours;
        else if (mons_aligned(*mi, &m))
            ++theirs;
    }
    if (ours >= 2 * theirs)
        add(10, "outnumbered");
    if (coop && m.props.exists(THREAT_KEY))
        add(-15, "you threatened them");
    if (_had_event(m, "broken_agreement"))
        add(-30, "you broke your word");
    if (skill == "intimidation" && physical && you.hp * 3 < you.hp_max)
        add(-15, "you're badly hurt");
    if (m.props.exists(GUARD_KEY) && (skill == "intimidation" || coop))
        add(-20, "on duty");
    const string f = dce_faction_of(m);
    if (!f.empty() && dce_faction_rep(f) <= -25)
        add(-30, "hostile faction");
    return mods;
}

int dce_social_chance(const monster &m, const string &skill, int attr,
                      int difficulty, int extra, bool physical)
{
    const int res = dce_social_resistance(m);
    if (res < 0)
        return 0;
    return dce_check_chance(skill, difficulty,
                            dce_social_situation(m, skill, physical) - res + extra,
                            attr);
}

// ---------------------------------------------------------------------------
// Resolution, XP, hostility
// ---------------------------------------------------------------------------

/// A hostile encounter resolved without a kill: its experience, once.
static void _resolved(monster &m, const char *how)
{
    if (m.props.exists(RESOLVED_KEY))
        return;
    m.props[RESOLVED_KEY] = true;
    if (!m.is_summoned() && !testbits(m.flags, MF_NO_REWARD)
        && !testbits(m.flags, MF_PACIFIED))
    {
        const int xp = exp_value(m);
        if (xp > 0)
            gain_exp(xp);
        m.flags |= MF_PACIFIED;
    }
    dsys_social_success(m, how);
}

void dce_social_escalate(monster &m)
{
    const int a = dce_attitude(m);
    if (a == DA_WARY || a == DA_NEUTRAL)
        _make_hostile(m);
}

// ---------------------------------------------------------------------------
// Offences, witnesses, reports
// ---------------------------------------------------------------------------

static vector<monster *> _witnesses(const monster &victim)
{
    vector<monster *> out;
    const string f = dce_faction_of(victim);
    if (f.empty())
        return out;
    for (monster_iterator mi; mi; ++mi)
    {
        if (dce_faction_of(**mi) != f || !mi->alive() || mi->asleep())
            continue;
        if (*mi == &victim || mi->see_cell(victim.pos()) || mi->see_cell(you.pos()))
            out.push_back(*mi);
    }
    return out;
}

static void _queue_report(const string &f, const string &event, int delta,
                          const string &instance, const monster &witness)
{
    CrawlVector &v = env.properties[REPORTS_KEY].get_vector();
    v.push_back(make_stringf("%s|%s|%d|%s|%d|%d", f.c_str(), event.c_str(),
                             delta, instance.c_str(), (int)witness.mid,
                             you.elapsed_time + 30 * TURN));
}

/// Reports reach the faction when a witness gets to an authority (a leader
/// of theirs nearby) or survives long enough to carry word back.
static void _process_reports()
{
    if (!env.properties.exists(REPORTS_KEY))
        return;
    CrawlVector &v = env.properties[REPORTS_KEY].get_vector();
    vector<string> keep;
    for (const auto &e : v)
    {
        const vector<string> p = split_string("|", e.get_string(), false);
        if (p.size() != 6)
            continue;
        monster *w = monster_by_mid(atoi(p[4].c_str()));
        if (!w || !w->alive())
            continue; // the word died with them
        bool authority = false;
        for (monster_iterator mi; mi; ++mi)
        {
            if (*mi != w && dce_faction_of(**mi) == p[0]
                && mi->props.exists(ROLE_KEY)
                && mi->props[ROLE_KEY].get_string() == "leader"
                && grid_distance(mi->pos(), w->pos()) <= 2)
            {
                authority = true;
            }
        }
        if (authority || atoi(p[5].c_str()) <= you.elapsed_time)
        {
            dce_faction_event(p[0], p[1], atoi(p[2].c_str()), p[3]);
            continue;
        }
        keep.push_back(e.get_string());
    }
    v.clear();
    for (const string &k : keep)
        v.push_back(k);
}

/// The crawler wronged a creature. Victims remember at once; witnesses of
/// its faction react on the spot and carry word.
void dce_social_offence(monster &victim, const string &type)
{
    const string f = dce_faction_of(victim);
    const string inst = make_stringf("%d", (int)victim.mid);
    int rel = 0, rep = 0;
    bool local = false;
    if (type == "assault")
        rel = -50, rep = -30, local = true;
    else if (type == "murder")
        rel = -100, rep = -60, local = true;
    else if (type == "theft")
        rel = -25, rep = -15;
    else if (type == "betray_ceasefire")
        rel = -35, rep = -40, local = true;
    else if (type == "exposed_deception")
        rel = -25;
    else if (type == "broken_agreement")
        rel = -35;
    if (rel && victim.alive())
        dce_relationship_event(victim, type, rel);
    if (type == "exposed_deception" || type == "broken_agreement" || f.empty())
        return;
    bool reported = false;
    for (monster *w : _witnesses(victim))
    {
        if (local && w->alive())
            _make_hostile(*w, w != &victim);
        else if (!local && (dce_attitude(*w) == DA_NEUTRAL
                            || dce_attitude(*w) == DA_FRIENDLY))
        {
            _stand_down(*w, true);
        }
        if (rep && !reported && w->alive() && (w != &victim || type != "murder"))
        {
            _queue_report(f, type, rep, inst, *w);
            reported = true;
        }
    }
    if (type == "theft" && _family(f) != "machines")
        you.props[DEBT_KEY].get_table()[f + "|theft|" + inst] = 25;
}

// ---------------------------------------------------------------------------
// Owned goods and theft
// ---------------------------------------------------------------------------
#define OWNER_KEY      "dce_owner"        // item prop: faction it belongs to

/// Level generation: goods lying near a settlement's or raider band's
/// people belong to them.
void dce_mark_owned_goods()
{
    vector<monster *> owners;
    for (monster_iterator mi; mi; ++mi)
    {
        _profile(**mi);
        const string fam = _family(dce_faction_of(**mi));
        if (fam == "settlement" || fam == "raiders")
            owners.push_back(*mi);
    }
    if (owners.empty())
        return;
    for (int i = 0; i < MAX_ITEMS; ++i)
    {
        item_def &it = env.item[i];
        if (!it.defined() || !in_bounds(it.pos) || it.is_type(OBJ_CORPSES, CORPSE_BODY)
            || it.base_type == OBJ_CORPSES || it.props.exists(OWNER_KEY))
        {
            continue;
        }
        for (monster *m : owners)
        {
            if (grid_distance(m->pos(), it.pos) <= 6)
            {
                it.props[OWNER_KEY] = dce_faction_of(*m);
                break;
            }
        }
    }
}

/// Picking up an item: goods belonging to a faction are theft if one of
/// its people sees it. The crawler is asked first. Returns false to leave
/// the item where it lies.
bool dce_take_item(item_def &it)
{
    if (!it.props.exists(OWNER_KEY) || !dce_use_based_skills())
        return true;
    const string f = it.props[OWNER_KEY].get_string();
    monster *witness = nullptr;
    for (monster_iterator mi; mi; ++mi)
    {
        if (dce_faction_of(**mi) != f || mi->asleep() || !mi->see_cell(you.pos())
            || dce_attitude(**mi) == DA_HOSTILE || dce_is_companion(**mi))
        {
            continue;
        }
        if (!witness || grid_distance(mi->pos(), you.pos())
                        < grid_distance(witness->pos(), you.pos()))
        {
            witness = *mi;
        }
    }
    if (witness)
    {
        const string q = make_stringf("%s belongs to %s, and %s is watching. "
            "Take it anyway?", uppercase_first(it.name(DESC_THE)).c_str(),
            dce_faction_name(f).c_str(), witness->name(DESC_THE).c_str());
        if (!yesno(q.c_str(), true, 'n'))
        {
            canned_msg(MSG_OK);
            return false;
        }
        const int value = item_value(it, true);
        mprf(MSGCH_TALK, "%s shouts: \"Thief!\"", witness->name(DESC_THE).c_str());
        dce_social_offence(*witness, "theft");
        // Restitution: 25 gold plus what it was worth.
        if (you.props.exists(DEBT_KEY))
        {
            CrawlHashTable &debts = you.props[DEBT_KEY].get_table();
            const string k = f + "|theft|" + make_stringf("%d", (int)witness->mid);
            if (debts.exists(k))
                debts[k] = debts[k].get_int() + value;
        }
    }
    it.props.erase(OWNER_KEY);
    return true;
}

/// Native hook: the crawler struck a creature (mon-behv.cc).
void dce_social_attacked(monster &m)
{
    if (!dce_use_based_skills() || dce_is_companion(m))
        return;
    _profile(m);
    if (m.props.exists(PARLEY_KEY) || m.props.exists(SURRENDER_KEY))
    {
        // Breaking a parley, or striking a creature that surrendered.
        dce_social_offence(m, "betray_ceasefire");
        m.props.erase(PARLEY_KEY);
        m.props.erase(SURRENDER_KEY);
        return;
    }
    const int a = dce_attitude(m);
    if (a == DA_HOSTILE || dce_faction_of(m).empty())
        return;
    // Damage from the crawler's own traps or blasts may be an accident.
    if (dsys_last_cause(m) == "trap")
    {
        const string f = dce_faction_of(m);
        CrawlHashTable &acc = you.props[ACCIDENT_KEY].get_table();
        const int n = acc.exists(f) ? acc[f].get_int() + 1 : 1;
        acc[f] = n;
        if (n == 1)
        {
            if (you.can_see(m))
                mprf(MSGCH_TALK, "%s shouts: \"Watch it!\"", m.name(DESC_THE).c_str());
            you.props[DEBT_KEY].get_table()[f + "|accident|" + to_string((int)m.mid)] = 25;
            return;
        }
    }
    dce_social_offence(m, "assault");
}

/// A creature died: murdering the peaceful is remembered; a leader's death
/// shakes its followers.
void dce_social_died(monster &m, bool by_player)
{
    _profile(m);
    const string f = dce_faction_of(m);
    if (f.empty())
        return;
    if (m.props.exists(ROLE_KEY) && m.props[ROLE_KEY].get_string() == "leader")
    {
        you.props[LEADER_DEAD].get_table()[f] = you.elapsed_time;
        if (by_player)
        {
            // Their enemies hear about it.
            for (const auto &e : you.props.exists(FREP_KEY)
                                 ? you.props[FREP_KEY].get_table()
                                 : CrawlHashTable())
            {
                if (_family(e.first) == "settlement" && _family(f) == "raiders")
                    dce_faction_event(e.first, "enemy_leader", 25, f);
            }
        }
    }
    if (by_player && (m.attitude != ATT_HOSTILE || m.props.exists(SURRENDER_KEY)))
        dce_social_offence(m, "murder");
}

// ---------------------------------------------------------------------------
// Territory
// ---------------------------------------------------------------------------

static bool _has_passage(const string &f)
{
    return !f.empty() && (dce_faction_rep(f) >= 25
                          || you.props.exists(PASSAGE_KEY)
                             && you.props[PASSAGE_KEY].get_table().exists(f));
}

void dce_grant_passage(const string &f)
{
    if (!f.empty())
        you.props[PASSAGE_KEY].get_table()[f] = true;
}

/// Wary territorial creatures warn intruders, then defend: three turns to
/// withdraw, talk, pay or fight.
static void _territory(monster &m)
{
    if (dce_attitude(m) != DA_WARY || !m.see_cell(you.pos()) || m.asleep()
        || dce_distracted(m) || m.props.exists("dce_wounded_beast")
        // Talking, or already given up: the ground can wait.
        || m.props.exists(PARLEY_KEY) || m.props.exists(SURRENDER_KEY))
    {
        return;
    }
    const string f = dce_faction_of(m);
    if (_has_passage(f))
        return;
    bool inside = false;
    if (m.props.exists(GUARD_KEY))
        inside = grid_distance(you.pos(), m.props[GUARD_KEY].get_coord()) <= 3;
    else if (m.props.exists(HOME_KEY))
        inside = grid_distance(you.pos(), m.props[HOME_KEY].get_coord()) <= 6;
    // Where the System drops a newcomer, and the shortest walk from there to
    // a passage, are nobody's ground: the warning comes once they leave it.
    if (inside && !m.props.exists(GUARD_KEY) && dce_world_near_arrival(you.pos()))
        inside = false;
    if (!inside)
    {
        if (m.props.exists(WARNED_KEY)
            && you.elapsed_time - m.props[WARNED_KEY].get_int() > 10 * TURN)
        {
            m.props.erase(WARNED_KEY);
        }
        return;
    }
    if (!m.props.exists(WARNED_KEY))
    {
        m.props[WARNED_KEY] = you.elapsed_time;
        if (m.props.exists(TOLL_KEY))
        {
            mprf(MSGCH_TALK, "%s blocks the way: \"Toll's %d gold. Pay, talk, "
                 "or go round.\"", m.name(DESC_THE).c_str(),
                 m.props[TOLL_KEY].get_int());
        }
        else if (_speaks(m))
        {
            mprf(MSGCH_TALK, "%s growls: \"This is %s's ground. Turn back.\"",
                 m.name(DESC_THE).c_str(), dce_faction_name(f).c_str());
        }
        else
            mprf(MSGCH_TALK, "%s bares its teeth at you.", m.name(DESC_THE).c_str());
        m.props[SEEN_KEY].get_table()["warns intruders"] = true;
        // A warning is a decision point: travel and exploration stop here,
        // as for a newly seen hostile, so the crawler chooses what to do.
        stop_running();
        dce_guide_topic("territory");
        return;
    }
    if (you.elapsed_time - m.props[WARNED_KEY].get_int() >= 3 * TURN)
    {
        mprf(MSGCH_WARN, "%s has had enough of you on its ground.",
             m.name(DESC_THE).c_str());
        vector<monster *> clan;
        for (monster_near_iterator mi(m.pos(), LOS_NO_TRANS); mi; ++mi)
            if (*mi != &m && !f.empty() && dce_faction_of(**mi) == f
                && dce_attitude(**mi) == DA_WARY)
            {
                clan.push_back(*mi);
            }
        _make_hostile(m, true);
        for (monster *c : clan)
            _make_hostile(*c, true);
    }
}

/// Defensive animals tolerate passers-by, not loiterers.
static void _defensive(monster &m)
{
    if (!m.props.exists(TEMPER_KEY) || m.props[TEMPER_KEY].get_string() != "defensive"
        || dce_attitude(m) != DA_NEUTRAL)
    {
        return;
    }
    // Where the crawler stood last turn: an animal that wandered up to a
    // crawler who kept walking away was passed by, not crowded.
    const coord_def was = m.props.exists("dce_adj_from")
        ? m.props["dce_adj_from"].get_coord() : you.pos();
    m.props["dce_adj_from"] = you.pos();
    if (adjacent(m.pos(), you.pos()))
    {
        if (was != you.pos()
            && grid_distance(you.pos(), m.pos()) >= grid_distance(was, m.pos()))
        {
            return;
        }
        const int n = m.props.exists(ADJ_KEY) ? m.props[ADJ_KEY].get_int() + 1 : 1;
        m.props[ADJ_KEY] = n;
        if (n == 2 && you.can_see(m))
            mprf("%s hisses and bristles. Too close.", m.name(DESC_THE).c_str());
        if (n >= 3)
            _make_hostile(m);
    }
    else
        m.props.erase(ADJ_KEY);
}

// ---------------------------------------------------------------------------
// Per-turn upkeep
// ---------------------------------------------------------------------------

void dce_social_turn()
{
    if (!dce_use_based_skills())
        return;
    for (monster_iterator mi; mi; ++mi)
    {
        _profile(**mi);
        if (mi->props.exists(PARLEY_KEY)
            && mi->props[PARLEY_KEY].get_int() <= you.elapsed_time)
        {
            // The talk ran out without an agreement.
            mi->props.erase(PARLEY_KEY);
            if (!mi->props.exists("dce_agreed") && dce_attitude(**mi) != DA_HOSTILE
                && !mi->props.exists(SURRENDER_KEY))
            {
                if (you.can_see(**mi))
                    mprf("%s is done talking.", mi->name(DESC_THE).c_str());
                _make_hostile(**mi, true);
            }
        }
        if (you.can_see(**mi))
        {
            _territory(**mi);
            _defensive(**mi);
            if (mi->behaviour == BEH_SEEK && mi->foe == MHITYOU)
                mi->props[SEEN_KEY].get_table()["attacks on sight"] = true;
            if (mons_is_fleeing(**mi))
                mi->props[SEEN_KEY].get_table()["flees when hurt"] = true;
        }
    }
    _process_reports();
}

// ---------------------------------------------------------------------------
// Information: real places and creatures
// ---------------------------------------------------------------------------

static bool _tell_passage(monster &m)
{
    const int here = dce_world_map(level_id::current());
    if (here < 0)
        return false;
    for (int l = 0; l < dce_link_count(); ++l)
    {
        int a, b, kind;
        dce_link_ends(l, a, b, kind);
        const string key = (kind == LINK_DESCENT ? "D" : "L") + to_string(l);
        if ((a != here && b != here) || dce_link_known(key))
            continue;
        const int other = a == here ? b : a;
        if (!dce_reveal_link(key))
            continue;
        mprf(MSGCH_TALK, "%s says: \"There's a %s out of here, to %s. Over "
             "that way.\"", m.name(DESC_THE).c_str(),
             dce_passage_kind_name(kind),
             kind == LINK_DESCENT ? "the next floor down"
                 : dce_district_display_name(dce_map_district(other)).c_str());
        return true;
    }
    return false;
}

static bool _tell_danger(monster &m)
{
    const monster *worst = nullptr;
    for (monster_iterator mi; mi; ++mi)
    {
        if (mi->attitude != ATT_HOSTILE || mi->is_firewood() || *mi == &m)
            continue;
        if (!worst || mi->get_experience_level() > worst->get_experience_level())
            worst = *mi;
    }
    if (!worst)
        return false;
    env.map_knowledge(worst->pos()).set_detected_monster(worst->type);
    mprf(MSGCH_TALK, "%s says: \"Watch out for %s; %s.\"",
         m.name(DESC_THE).c_str(), worst->name(DESC_A, true).c_str(),
         dce_boss_rank(*worst) ? "they run this place"
                               : "it's around here somewhere");
    return true;
}

static bool _tell_boss(monster &m)
{
    const string where = dce_district_boss_hint();
    if (where.empty())
        return false;
    mprf(MSGCH_TALK, "%s says: \"%s\"", m.name(DESC_THE).c_str(), where.c_str());
    return true;
}

static bool _tell_lead(monster &m)
{
    const string lead = dce_quest_lead();
    if (lead.empty())
        return false;
    mprf(MSGCH_TALK, "%s says: \"%s\"", m.name(DESC_THE).c_str(), lead.c_str());
    return true;
}

/// Give one piece of information this creature hasn't given yet.
static bool _inform(monster &m, bool restricted)
{
    CrawlHashTable &told = m.props[TOLD_KEY].get_table();
    vector<pair<const char *, bool (*)(monster &)>> topics =
        { { "passage", _tell_passage }, { "danger", _tell_danger } };
    if (restricted)
        topics = { { "boss", _tell_boss }, { "lead", _tell_lead },
                   { "passage", _tell_passage } };
    for (const auto &t : topics)
    {
        if (told.exists(t.first))
            continue;
        told[t.first] = true;
        if (t.second(m))
            return true;
    }
    mprf(MSGCH_TALK, "%s says: \"That's all I know.\"", m.name(DESC_THE).c_str());
    return false;
}

void dce_reveal_intent(monster &m)
{
    _profile(m);
    const string motive = m.props.exists(MOTIVE_KEY) ? m.props[MOTIVE_KEY].get_string()
                                                      : "survival";
    vector<string> why;
    dce_social_situation(m, "conversation", false, &why);
    mprf("You read %s: it wants %s.%s%s", m.name(DESC_THE).c_str(), motive.c_str(),
         why.empty() ? "" : " Weighing on it: ", why.empty() ? "" : why[0].c_str());
    m.props[INTENT_KEY] = true;
}

// ---------------------------------------------------------------------------
// Surrender
// ---------------------------------------------------------------------------

bool dce_try_surrender(monster &t, bool ok)
{
    const bool reason = t.hit_points * 4 <= t.max_hit_points
        || _leader_recently_dead(dce_faction_of(t))
        || t.has_ench(ENCH_FEAR) || t.props.exists(PARLEY_KEY);
    int ours = 1, theirs = 1;
    for (monster_near_iterator mi(t.pos(), LOS_NO_TRANS); mi; ++mi)
    {
        if (*mi == &t)
            continue;
        if (mi->friendly())
            ++ours;
        else if (mons_aligned(*mi, &t))
            ++theirs;
    }
    const bool qualifies = reason || ours >= 2 * theirs;
    if (!ok || !qualifies || dce_boss_rank(t) >= 3)
    {
        mprf("%s refuses to give up.", t.name(DESC_THE).c_str());
        t.props[THREAT_KEY] = true;
        dce_social_escalate(t);
        return true;
    }
    t.props[SURRENDER_KEY] = true;
    t.props.erase(PARLEY_KEY);
    t.attitude = ATT_GOOD_NEUTRAL;
    t.behaviour = BEH_WANDER;
    t.foe = MHITNOT;
    mons_att_changed(&t);
    mprf(MSGCH_FRIEND_ACTION, "%s throws down its weapon and surrenders!",
         t.name(DESC_THE).c_str());
    _resolved(t, "surrender");
    return true;
}

static bool _surrender_terms(monster &m)
{
    Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
    menu.set_title(new MenuEntry(make_stringf("%s has surrendered. Terms:",
                   uppercase_first(m.name(DESC_THE)).c_str()), MEL_TITLE));
    menu.add_entry(new MenuEntry("Let them go", MEL_ITEM, 1, 'a'));
    menu.add_entry(new MenuEntry("Disarm them (they drop weapon and armour)",
                                 MEL_ITEM, 1, 'b'));
    if (_speaks(m))
        menu.add_entry(new MenuEntry("Make them talk (information)", MEL_ITEM, 1, 'c'));
    menu.add_entry(new MenuEntry("Take everything they carry", MEL_ITEM, 1, 'd'));
    if (dce_recruit_possible(m))
        menu.add_entry(new MenuEntry("Recruit them", MEL_ITEM, 1, 'e'));
    vector<MenuEntry *> sel = menu.show();
    if (sel.empty())
        return false;
    const int k = sel[0]->hotkeys[0];
    switch (k)
    {
    case 'a':
        mprf("%s backs away, then runs.", m.name(DESC_THE).c_str());
        dce_relationship_event(m, "spared", 5);
        m.props.erase(SURRENDER_KEY);
        _stand_down(m, false);
        m.add_ench(mon_enchant(ENCH_FEAR, &you, 20 * TURN));
        return true;
    case 'b':
    case 'd':
    {
        int dropped = 0;
        for (int s = 0; s < NUM_MONSTER_SLOTS; ++s)
        {
            const mon_inv_type slot = static_cast<mon_inv_type>(s);
            if (m.inv[slot] == NON_ITEM)
                continue;
            if (k == 'b' && slot != MSLOT_WEAPON && slot != MSLOT_ALT_WEAPON
                && slot != MSLOT_ARMOUR && slot != MSLOT_SHIELD
                && slot != MSLOT_MISSILE)
            {
                continue;
            }
            if (m.drop_item(slot, false))
                ++dropped;
        }
        mprf(dropped ? "%s drops what you asked for." : "%s has nothing to hand over.",
             m.name(DESC_THE).c_str());
        return true;
    }
    case 'c':
        _inform(m, true);
        return true;
    case 'e':
        return dce_recruit(m, "surrender");
    }
    return false;
}

// ---------------------------------------------------------------------------
// The conversation menu
// ---------------------------------------------------------------------------

namespace
{
    struct talk_option
    {
        string label;       // what you say
        string skill;       // "" when no roll is involved
        int attr;
        int difficulty;
        int extra;          // option-specific modifier
        int range;          // max distance
        bool physical;
        string detail;      // cost, payment, risk
        std::function<bool(monster &, bool)> act;   // (target, success)
    };
}

static bool _pay(int gold)
{
    if (you.gold < gold)
    {
        mprf("You don't have %d gold.", gold);
        return false;
    }
    you.del_gold(gold);
    return true;
}

static int _bargained(int price)
{
    const int pct = min(20, 5 + dce_pskill("negotiation"));
    return max(1, price * (100 - pct) / 100);
}

/// Build the options for this creature right now.
static vector<talk_option> _options(monster &m)
{
    vector<talk_option> o;
    const int att = dce_attitude(m);
    const string f = dce_faction_of(m);
    const bool speaks = _speaks(m);
    const bool animal = _animal(m);
    const bool hostile = att == DA_HOSTILE;
    const bool in_parley = m.props.exists(PARLEY_KEY);
    const int toll = m.props.exists(TOLL_KEY) ? m.props[TOLL_KEY].get_int() : 0;

    if (att == DA_SURRENDERED)
    {
        o.push_back({ "Set terms of surrender", "", DCE_CHA, 0, 0, 3, false,
                      "one action",
                      [](monster &t, bool) { return _surrender_terms(t); } });
        return o;
    }

    if (speaks)
    {
        if (hostile && !in_parley)
        {
            o.push_back({ "Call for a parley", "conversation", DCE_CHA,
                          DIFF_STANDARD, 0, 3, false,
                          "one action; it stops attacking for 3 turns if it agrees",
                          [](monster &t, bool ok)
            {
                if (!ok)
                {
                    mprf("%s isn't listening.", t.name(DESC_THE).c_str());
                    return true;
                }
                t.props[PARLEY_KEY] = you.elapsed_time + 3 * TURN;
                // A fresh start: if talk leaves it wary, it warns again
                // before it defends its ground.
                t.props.erase(WARNED_KEY);
                _stand_down(t, true);
                mprf("%s lowers its weapon: \"Talk, then. Quickly.\"",
                     t.name(DESC_THE).c_str());
                return true;
            } });
        }
        if (!hostile || in_parley)
        {
            if (att != DA_ALLIED)
            {
                o.push_back({ "Ask what they know about this place", "conversation",
                              DCE_CHA, 0, 0, 1, false, "one action; public information",
                              [](monster &t, bool ok)
                {
                    if (!ok)
                    {
                        mprf("%s won't say.", t.name(DESC_THE).c_str());
                        return true;
                    }
                    _inform(t, false);
                    dce_relationship_event(t, "first_coop", 5);
                    return true;
                } });
                o.push_back({ "Ask who runs this place and what's worth having",
                              "conversation", DCE_CHA, 40, 0, 1, false,
                              "one action; restricted information",
                              [](monster &t, bool ok)
                {
                    if (ok)
                        _inform(t, true);
                    else
                        mprf("%s clams up.", t.name(DESC_THE).c_str());
                    return true;
                } });
            }
            if (toll && !_has_passage(f))
            {
                o.push_back({ make_stringf("Pay the toll (%d gold)", toll), "",
                              DCE_CHA, 0, 0, 3, false,
                              make_stringf("one action; %d gold", toll),
                              [toll, f](monster &t, bool)
                {
                    if (!_pay(toll))
                        return false;
                    dce_grant_passage(f);
                    t.props["dce_agreed"] = true;
                    mprf("%s pockets the gold and steps aside.", t.name(DESC_THE).c_str());
                    _resolved(t, "toll");
                    return true;
                } });
                const int haggled = _bargained(toll);
                o.push_back({ make_stringf("Haggle the toll down to %d gold", haggled),
                              "negotiation", DCE_CHA, DIFF_STANDARD, 0, 3, false,
                              make_stringf("one action; %d gold if it works", haggled),
                              [haggled, f](monster &t, bool ok)
                {
                    if (!ok)
                    {
                        mprf("%s spits. \"Full price.\"", t.name(DESC_THE).c_str());
                        return true;
                    }
                    if (!_pay(haggled))
                        return false;
                    dce_grant_passage(f);
                    t.props["dce_agreed"] = true;
                    mprf("%s grumbles and takes the %d.", t.name(DESC_THE).c_str(),
                         haggled);
                    _resolved(t, "negotiation");
                    return true;
                } });
            }
            if ((att == DA_WARY || in_parley) && !_has_passage(f))
            {
                o.push_back({ "Negotiate passage through their ground",
                              "negotiation", DCE_CHA, 40, 0, 3, false,
                              "one action; no payment if it works",
                              [f](monster &t, bool ok)
                {
                    if (!ok)
                    {
                        mprf("%s shakes its head.", t.name(DESC_THE).c_str());
                        return true;
                    }
                    dce_grant_passage(f);
                    t.props["dce_agreed"] = true;
                    _stand_down(t, false);
                    mprf("%s grunts: \"Pass, then. Don't make us regret it.\"",
                         t.name(DESC_THE).c_str());
                    _resolved(t, "negotiation");
                    return true;
                } });
                o.push_back({ "Claim you're expected (false authorization)",
                              "deception", DCE_CHA, 40, 0, 3, false,
                              "one action; if found out, they won't forget",
                              [f](monster &t, bool ok)
                {
                    t.props[CLAIM_KEY].get_table()["authorized"] = you.elapsed_time;
                    if (!ok)
                    {
                        mprf("%s narrows its eyes. \"Nobody told me.\"",
                             t.name(DESC_THE).c_str());
                        dce_social_offence(t, "exposed_deception");
                        dce_social_escalate(t);
                        return true;
                    }
                    dce_grant_passage(f);
                    t.props["dce_agreed"] = true;
                    _stand_down(t, false);
                    mprf("%s waves you through.", t.name(DESC_THE).c_str());
                    _resolved(t, "deception");
                    return true;
                } });
            }
            if (att == DA_WARY || in_parley)
            {
                const bool phys = you.strength() >= dce_cha();
                o.push_back({ "Tell them to clear off", "intimidation",
                              phys ? DCE_STR : DCE_CHA, 40, 0, 3, phys,
                              "one action; failure makes them hostile",
                              [](monster &t, bool ok)
                {
                    t.props[THREAT_KEY] = true;
                    if (!ok)
                    {
                        _make_hostile(t);
                        return true;
                    }
                    t.add_ench(mon_enchant(ENCH_FEAR, &you, 10 * TURN));
                    behaviour_event(&t, ME_SCARE, &you);
                    mprf("%s backs off.", t.name(DESC_THE).c_str());
                    _resolved(t, "intimidation");
                    return true;
                } });
            }
        }
        if (hostile || in_parley)
        {
            o.push_back({ "Demand their surrender (presence)", "intimidation",
                          DCE_CHA, 60, 0, 3, false,
                          "one action; failure may make things worse",
                          [](monster &t, bool ok) { return dce_try_surrender(t, ok); } });
            o.push_back({ "Demand their surrender (show of force)", "intimidation",
                          DCE_STR, 60, 0, 3, true,
                          "one action; failure may make things worse",
                          [](monster &t, bool ok) { return dce_try_surrender(t, ok); } });
            o.push_back({ "Warn them reinforcements are coming", "deception",
                          DCE_CHA, 40, 0, 3, false,
                          "one action; it backs off if it believes you",
                          [](monster &t, bool ok)
            {
                t.props[CLAIM_KEY].get_table()["reinforcements"] = you.elapsed_time;
                if (!ok)
                {
                    mprf("%s laughs at you.", t.name(DESC_THE).c_str());
                    return true;
                }
                t.add_ench(mon_enchant(ENCH_FEAR, &you, 8 * TURN));
                behaviour_event(&t, ME_SCARE, &you);
                mprf("%s glances around and backs away.", t.name(DESC_THE).c_str());
                return true;
            } });
        }
        if (dce_recruit_possible(m))
        {
            o.push_back({ dce_recruit_label(m), dce_recruit_skill(m), DCE_CHA, 60, 0, 1,
                          false, dce_recruit_cost(m),
                          [](monster &t, bool ok)
            {
                if (!ok)
                {
                    mprf("%s shakes their head. Not now.", t.name(DESC_THE).c_str());
                    return true;
                }
                return dce_recruit(t, "talk");
            } });
        }
        if (dce_owes_restitution(f) && !hostile)
        {
            const int owed = dce_restitution_owed(f);
            o.push_back({ make_stringf("Offer restitution (%d gold)", owed), "", DCE_CHA,
                          0, 0, 1, false, make_stringf("one action; %d gold", owed),
                          [owed, f](monster &t, bool)
            {
                if (!_pay(owed))
                    return false;
                dce_pay_restitution(f);
                mprf("%s takes the gold. \"That settles that.\"", t.name(DESC_THE).c_str());
                return true;
            } });
        }
        if (!hostile && att != DA_ALLIED)
        {
            o.push_back({ "Offer a gift (10 gold)", "", DCE_CHA, 0, 0, 1, false,
                          "one action; your next request is easier",
                          [](monster &t, bool)
            {
                if (!_pay(10))
                    return false;
                t.props[OFFER_KEY] = you.elapsed_time + 5 * TURN;
                dce_relationship_event(t, "gift", 5);
                mprf("%s accepts the gift.", t.name(DESC_THE).c_str());
                return true;
            } });
        }
    }
    if (animal)
    {
        o.push_back({ "Assess its temperament", "", DCE_CHA, 0, 0, LOS_RADIUS, false,
                      "free",
                      [](monster &t, bool)
        {
            _profile(t);
            mprf("%s is %s and %s. A hurt hostile animal can be calmed with a "
                 "treat below %d%% health; a calm one can be bonded.",
                 uppercase_first(t.name(DESC_THE)).c_str(),
                 t.props.exists(TEMPER_KEY) ? t.props[TEMPER_KEY].get_string().c_str()
                                            : "unreadable",
                 get_damage_level_string(t.holiness(), mons_get_damage_level(t)).c_str(), dce_calm_threshold());
            t.props[INTENT_KEY] = true;
            return false;
        } });
    }
    return o;
}

static monster *_talk_target()
{
    vector<monster *> near;
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (you.can_see(**mi) && !mi->is_firewood() && mi->type != MONS_SAFE_ROOM_GUIDE
            && grid_distance(mi->pos(), you.pos()) <= 3)
        {
            near.push_back(*mi);
        }
    if (near.size() == 1)
        return near[0];
    dist spd;
    direction_chooser_args args;
    args.restricts = DIR_TARGET;
    args.mode = TARG_ANY;
    args.range = LOS_RADIUS;
    args.needs_path = false;
    args.top_prompt = "Talk to whom?";
    direction(spd, args);
    if (!spd.isValid)
        return nullptr;
    monster *m = monster_at(spd.target);
    return m && you.can_see(*m) ? m : nullptr;
}

/// The options a creature offers, for interfaces: label, skill, likelihood,
/// detail, range.
vector<pair<string, string>> dce_talk_option_lines(monster &m)
{
    vector<pair<string, string>> out;
    if (dce_intel_class(m) <= DI_INSTINCTIVE || !_can_communicate(m))
        return out;
    for (const auto &o : _options(m))
    {
        const string likely = o.skill.empty() ? "certain"
            : dce_likelihood(dce_social_chance(m, o.skill, o.attr, o.difficulty,
                                               o.extra, o.physical));
        out.emplace_back(o.label, make_stringf("%s%s%s; %s; within %d",
            o.skill.empty() ? "" : dce_pskill_name(o.skill).c_str(),
            o.skill.empty() ? "" : ", ", likely.c_str(), o.detail.c_str(), o.range));
    }
    return out;
}

/// Talk: the contextual social menu. Opening and cancelling are free; a
/// committed response takes an action. Returns true if time passed.
bool dce_talk_to(monster &m)
{
    _profile(m);
    if (m.type == MONS_SAFE_ROOM_GUIDE)
        return false;
    if (dce_intel_class(m) <= DI_INSTINCTIVE)
    {
        mprf("%s doesn't understand anything you could say.",
             uppercase_first(m.name(DESC_THE)).c_str());
        return false;
    }
    if (!_can_communicate(m))
    {
        mprf("%s is beyond reason right now.", uppercase_first(m.name(DESC_THE)).c_str());
        return false;
    }
    const vector<talk_option> opts = _options(m);
    if (opts.empty())
    {
        mprf("You have nothing to say to %s right now.", m.name(DESC_THE).c_str());
        return false;
    }
    const int d = grid_distance(m.pos(), you.pos());
    const int att = dce_attitude(m);
    Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
    menu.set_title(new MenuEntry(make_stringf("%s <%s>[%s %s]</%s> %s, %s",
        uppercase_first(m.name(DESC_THE)).c_str(), dce_attitude_colour(att),
        dce_attitude_symbol(att), dce_attitude_name(att), dce_attitude_colour(att),
        dce_relationship_status(dce_relationship(m)),
        dce_faction_of(m).empty() ? dce_intel_name(dce_intel_class(m))
                                  : dce_faction_name(dce_faction_of(m)).c_str()),
        MEL_TITLE));
    int key = 'a';
    for (const talk_option &o : opts)
    {
        const bool reach = d <= o.range;
        const string skill = o.skill.empty() ? "" : o.skill == "intimidation"
            ? make_stringf("Intimidation/%s", o.attr == DCE_STR ? "Str" : "Cha")
            : dce_pskill_name(o.skill);
        const string likely = o.skill.empty() ? "certain"
            : dce_likelihood(dce_social_chance(m, o.skill, o.attr, o.difficulty,
                                               o.extra, o.physical));
        string line = make_stringf("%s <darkgrey>[%s%s%s; %s]</darkgrey>",
            o.label.c_str(), skill.c_str(), skill.empty() ? "" : ", ",
            likely.c_str(), o.detail.c_str());
        if (!reach)
            line += make_stringf(" <red>(get within %d)</red>", o.range);
        menu.add_entry(new MenuEntry(line, MEL_ITEM, 1, key++));
    }
    vector<MenuEntry *> sel = menu.show();
    if (sel.empty())
        return false;
    const talk_option &o = opts[sel[0]->hotkeys[0] - 'a'];
    if (d > o.range)
    {
        mprf("You need to be within %d of %s for that.", o.range,
             m.name(DESC_THE).c_str());
        return false;
    }
    bool ok = true;
    if (!o.skill.empty())
    {
        const int res = dce_social_resistance(m);
        const string ctx = make_stringf("social:%d:%s", (int)m.mid, o.label.c_str());
        const int mods = dce_social_situation(m, o.skill, o.physical) - res + o.extra;
        if (dce_check_blocked(ctx, o.skill, mods, o.attr))
        {
            mprf("%s already turned that down, and nothing has changed.",
                 uppercase_first(m.name(DESC_THE)).c_str());
            return false;
        }
        const int base = 70 + 5 * (dce_attr_effective(o.attr) - 10)
                         + 6 * dce_pskill(o.skill) - o.difficulty + mods;
        ok = base >= 100 || dce_check(o.skill, o.difficulty, mods, ctx, true, o.attr);
    }
    const bool acted = o.act(m, ok);
    if (acted && !o.skill.empty())
        dsys_social_attempt(m, o.skill, ok);
    return acted;
}

bool dce_talk()
{
    monster *m = _talk_target();
    if (!m)
    {
        mpr("There's nobody near enough to talk to.");
        return false;
    }
    return dce_talk_to(*m);
}

// ---------------------------------------------------------------------------
// Inspection and notes
// ---------------------------------------------------------------------------

void dce_learn_species(const monster &m, const string &trait, bool announce)
{
    if (!you.can_see(m) || trait.empty())
        return;
    // Keyed by name, not enum value: stable across save versions.
    const string kind = mons_type_name(m.type, DESC_PLAIN);
    CrawlHashTable &kinds = you.props[KIND_KEY].get_table();
    CrawlHashTable &known = kinds[kind].get_table();
    if (known.exists(trait))
        return;
    known[trait] = true;
    if (announce)
        mprf("<cyan>Noted for later: %s (%s).</cyan>",
         pluralise_monster(kind).c_str(), trait.c_str());
}

/// What the crawler knows about a creature (inspection panel lines).
vector<pair<string, string>> dce_inspect_lines(const monster &mc)
{
    monster &m = const_cast<monster &>(mc);
    _profile(m);
    vector<pair<string, string>> out;
    const int att = dce_attitude(m);
    out.emplace_back("Attitude", make_stringf("[%s] %s", dce_attitude_symbol(att),
                                              dce_attitude_name(att)));
    for (const auto &l : dce_creature_lines(m))
        out.push_back(l);
    out.emplace_back("Mind", dce_intel_name(dce_intel_class(m)));
    if (m.props.exists(TEMPER_KEY))
        out.emplace_back("Temperament", m.props[TEMPER_KEY].get_string());
    if (!dce_faction_of(m).empty())
    {
        const int r = dce_faction_rep(dce_faction_of(m));
        out.emplace_back("Faction", make_stringf("%s (%s)",
            dce_faction_name(dce_faction_of(m)).c_str(), dce_faction_tier(r)));
    }
    if (_speaks(m) || _animal(m))
    {
        out.emplace_back("Relationship", make_stringf("%s (%d)",
            dce_relationship_status(dce_relationship(m)), dce_relationship(m)));
    }
    if (m.props.exists(INTENT_KEY) && m.props.exists(MOTIVE_KEY))
        out.emplace_back("Wants", m.props[MOTIVE_KEY].get_string());
    if (m.props.exists(SEEN_KEY))
    {
        vector<string> seen;
        for (const auto &e : m.props[SEEN_KEY].get_table())
            seen.push_back(e.first);
        out.emplace_back("Seen", comma_separated_line(seen.begin(), seen.end()));
    }
    // What this kind of creature was seen doing before, anywhere.
    const string kind = mons_type_name(m.type, DESC_PLAIN);
    if (you.props.exists(KIND_KEY) && you.props[KIND_KEY].get_table().exists(kind))
    {
        vector<string> known;
        for (const auto &e : you.props[KIND_KEY].get_table()[kind].get_table())
            known.push_back(e.first);
        out.emplace_back("Known for", comma_separated_line(known.begin(), known.end()));
    }
    vector<string> acts;
    if (dce_social_resistance(m) >= 0)
        acts.push_back("talk");
    if (_animal(m) && dce_companion_candidate(m))
        acts.push_back("calm or bond with treats");
    if (_machine(m) && m.attitude == ATT_HOSTILE)
        acts.push_back("electronic shutdown (adjacent)");
    if (att != DA_ALLIED)
        acts.push_back("attack");
    out.emplace_back("You could", comma_separated_line(acts.begin(), acts.end()));
    return out;
}

vector<pair<string, string>> dce_social_notes()
{
    vector<pair<string, string>> out;
    for (const auto &l : dce_reputation_lines())
        out.push_back(l);
    if (you.props.exists(PASSAGE_KEY))
        for (const auto &e : you.props[PASSAGE_KEY].get_table())
            out.emplace_back(dce_faction_name(e.first), "lets you pass");
    // What the crawler owes, and for what (paid by talking to them).
    if (you.props.exists(DEBT_KEY))
    {
        for (const auto &e : you.props[DEBT_KEY].get_table())
        {
            const vector<string> p = split_string("|", e.first);
            if (p.size() < 2)
                continue;
            out.emplace_back(dce_faction_name(p[0]),
                make_stringf("you owe %d gold restitution (%s)",
                             e.second.get_int(), p[1].c_str()));
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Restitution
// ---------------------------------------------------------------------------

bool dce_owes_restitution(const string &f)
{
    if (f.empty() || !you.props.exists(DEBT_KEY))
        return false;
    for (const auto &e : you.props[DEBT_KEY].get_table())
        if (starts_with(e.first, f + "|"))
            return true;
    return false;
}

int dce_restitution_owed(const string &f)
{
    if (!you.props.exists(DEBT_KEY))
        return 0;
    for (const auto &e : you.props[DEBT_KEY].get_table())
        if (starts_with(e.first, f + "|"))
            return e.second.get_int();
    return 0;
}

/// Pays one offence: +15 standing, and local tempers cool.
void dce_pay_restitution(const string &f)
{
    CrawlHashTable &debts = you.props[DEBT_KEY].get_table();
    string first;
    for (const auto &e : debts)
        if (starts_with(e.first, f + "|"))
        {
            first = e.first;
            break;
        }
    if (first.empty())
        return;
    debts.erase(first);
    dce_faction_event(f, "restitution", 15, first);
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (dce_faction_of(**mi) == f && mi->attitude == ATT_HOSTILE
            && !dce_boss_rank(**mi))
        {
            _stand_down(**mi, true);
        }
}
