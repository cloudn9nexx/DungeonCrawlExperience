/**
 * @file
 * @brief Crawler skills: practical and social skills, and use-based
 *        progression of every skill for Earth survivors.
 *
 * Survivors don't spend kill experience on skills. A skill grows when it is
 * used for something that matters: fighting something that is a real threat,
 * cooking a meal, talking a creature down. Each source of practice runs dry:
 * a creature only teaches so much, the same recipe or the same conversation
 * partner teaches less every time, and nothing is learned from practising on
 * harmless things. Character experience (XL) is separate and still comes
 * from deeds.
 *
 * Native skills keep their native scale and effects; practice puts skill
 * points into them directly. Practical and social skills live in the
 * crawler's props on the same 0-27 scale (stored in tenths).
 */

#include "AppHdr.h"

#include "dsystem.h"

#include "act-iter.h"
#include "message.h"
#include "mon-tentacle.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "skills.h"
#include "stringutil.h"

#define PSKILLS_KEY   "dce_pskills"    // id -> tenths of a level
#define PCTX_KEY      "dce_pskill_ctx" // "id|context" -> times practised
#define LESSONS_KEY   "dce_lessons"    // monster: practice it can still teach
#define TURN_KEY      "dce_practice_turn"
#define TURN_USE_KEY  "dce_practice_used"

namespace
{
    struct pskill_def
    {
        const char *id;
        const char *name;
        const char *use;
    };
}

// Roster: practical skills, then social ones. (Names per the Floor 1
// checklist; numbers provisional until the skill specification arrives.)
static const vector<pskill_def> pskills =
{
    { "medicine",   "Medicine",
      "Treating wounds, poison and illness with dressings and drugs." },
    { "engineering", "Engineering",
      "Repairing and reinforcing equipment, doors and structures." },
    { "electronics", "Electronics",
      "Machines, power and circuitry: turrets, drones, panels." },
    { "traps",      "Traps",
      "Placing, spotting, disarming and recovering traps." },
    { "explosives", "Explosives Handling",
      "Building, placing and surviving explosive devices." },
    { "salvage",    "Salvage",
      "Getting useful material out of corpses, wreckage and scrap." },
    { "cooking",    "Cooking",
      "Meals and treats from what the dungeon provides." },
    { "athletics",  "Athletics",
      "Climbing, swimming, sprinting and shoving." },
    { "performance", "Performance",
      "Distraction, showmanship and playing to the crowd." },
    { "conversation", "Conversation",
      "Talking creatures round and reading what they want." },
    { "negotiation", "Negotiation",
      "Terms, prices, passage and surrender." },
    { "deception",  "Deception",
      "Bluffing, lying and misdirection." },
    { "intimidation", "Intimidation",
      "Making creatures back down, surrender or flee." },
    { "animal_handling", "Animal Handling",
      "Calming, reading and befriending animals." },
};

const vector<string> &dce_pskill_ids()
{
    static vector<string> ids;
    if (ids.empty())
        for (const auto &p : pskills)
            ids.push_back(p.id);
    return ids;
}

static const pskill_def *_pskill(const string &id)
{
    for (const auto &p : pskills)
        if (id == p.id)
            return &p;
    return nullptr;
}

string dce_pskill_name(const string &id)
{
    const pskill_def *p = _pskill(id);
    return p ? p->name : id;
}

int dce_pskill10(const string &id)
{
    if (!you.props.exists(PSKILLS_KEY))
        return 0;
    const CrawlHashTable &h = you.props[PSKILLS_KEY].get_table();
    return h.exists(id) ? h[id].get_int() : 0;
}

int dce_pskill(const string &id)
{
    return dce_pskill10(id) / 10;
}

void dce_pskill_set(const string &id, int tenths)
{
    you.props[PSKILLS_KEY].get_table()[id] = max(0, min(270, tenths));
}

/// Practise a practical or social skill. weight: how much the act was worth
/// (1 routine, 2 demanding, 3 exceptional). context: what was practised on
/// (a creature, a recipe, a device): repeating the same one teaches less.
/// Returns true if the skill gained a level.
bool dce_pskill_practice(const string &id, int weight, const string &context)
{
    if (!dce_use_based_skills() || !_pskill(id) || weight <= 0)
        return false;
    CrawlHashTable &ctx = you.props[PCTX_KEY].get_table();
    const string ck = id + "|" + context;
    const int seen = ctx.exists(ck) ? ctx[ck].get_int() : 0;
    ctx[ck] = seen + 1;
    const int now = dce_pskill10(id);
    const int lvl = now / 10;
    // Tenths gained: a few uses per level early, many more later; a context
    // stops teaching after a while.
    int gain = div_rand_round(weight * 40 * 10, (10 + 3 * lvl) * (1 + seen));
    if (seen >= 6)
        gain = 0;
    if (gain <= 0)
        return false;
    dce_pskill_set(id, now + gain);
    const int after = dce_pskill(id);
    if (after > lvl)
    {
        mprf(MSGCH_INTRINSIC_GAIN, "Your %s skill increases to level %d!",
             dce_pskill_name(id).c_str(), after);
        dsys_skill_milestone(dce_pskill_name(id), after);
        return true;
    }
    return false;
}

vector<pair<string, string>> dce_pskill_lines(bool all)
{
    vector<pair<string, string>> out;
    for (const auto &p : pskills)
    {
        const int t = dce_pskill10(p.id);
        if (!t && !all)
            continue;
        out.emplace_back(make_stringf("%s %d.%d", p.name, t / 10, t % 10), p.use);
    }
    return out;
}

// ---------------------------------------------------------------------------
// Use-based progression of native skills
// ---------------------------------------------------------------------------

bool dce_use_based_skills()
{
    return dce_attributes_active();
}

/// The creature this practice is learned from: the most dangerous hostile
/// in sight that is a real threat. Harmless things teach nothing.
static monster *_lesson_source()
{
    monster *best = nullptr;
    int best_threat = MTHRT_EASY - 1;
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
    {
        if (mi->wont_attack() || mi->is_firewood() || mons_is_tentacle_or_tentacle_segment(mi->type))
            continue;
        const int t = mons_threat_level(**mi);
        if (t > best_threat)
            best = *mi, best_threat = t;
    }
    return best;
}

/// How much one creature can teach before it has nothing left to show.
static int _lessons_of(monster &m)
{
    if (!m.props.exists(LESSONS_KEY))
        m.props[LESSONS_KEY] = 8 + 4 * m.get_hit_dice();
    return m.props[LESSONS_KEY].get_int();
}

/// exercise() for survivors (skills.cc).
void dce_practice_native(skill_type sk, int deg)
{
    if (deg <= 0 || you.skills[sk] >= MAX_SKILL_LEVEL)
        return;
    monster *src = _lesson_source();
    if (!src)
        return;
    int &left = src->props[LESSONS_KEY].get_int() = _lessons_of(*src);
    if (left <= 0)
        return;

    // A few units per skill per turn: flailing faster doesn't teach more.
    if (!you.props.exists(TURN_KEY)
        || you.props[TURN_KEY].get_int() != you.num_turns)
    {
        you.props[TURN_KEY] = you.num_turns;
        you.props[TURN_USE_KEY].new_table();
    }
    CrawlHashTable &used = you.props[TURN_USE_KEY].get_table();
    const string sk_key = skill_name(sk);
    const int used_now = used.exists(sk_key) ? used[sk_key].get_int() : 0;
    deg = min(deg, 3 - used_now);
    if (deg <= 0)
        return;
    used[sk_key] = used_now + deg;
    deg = min(deg, left);
    left -= deg;
    src->props[LESSONS_KEY] = left;
    if (left <= 0 && you.can_see(*src))
    {
        mprf("You've learned all fighting %s can teach you.",
             src->name(DESC_THE).c_str());
    }

    // Skill points: a level takes 10 + 2 x level units of real practice.
    const int lvl = you.skills[sk];
    const int span = max(1, (int)skill_exp_needed(lvl + 1, sk)
                            - (int)skill_exp_needed(lvl, sk));
    const int pts = max(1, div_rand_round(deg * span, 10 + 2 * lvl));
    const int old_level = you.skill(sk, 10, true);
    you.skill_points[sk] += pts;
    you.should_show_skill.set(sk);
    check_skill_level_change(sk);
    if (you.skill(sk, 10, true) > old_level)
        you.redraw_experience = true;
}
