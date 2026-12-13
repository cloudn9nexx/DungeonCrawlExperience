/**
 * @file
 * @brief Crawler skills: practical and social skills, and use-based
 *        progression of every skill for Earth survivors.
 *
 * Survivors don't spend kill experience on skills. Every skill, native or
 * crawler, advances through practice: meaningful attacks, defence against
 * real attacks, casting, practical tasks, social contests, lessons. Rank R
 * needs 12 + 8R + 2R^2 practice to reach R+1; ordinary ranks stop at 15.
 * A creature only teaches so much (12 practice-generating uses per skill, 36
 * for a boss); one action practises a skill once however many it hits.
 *
 * Native skills keep their native scale (rank 5 = native level 5) and
 * effects; partial practice shows as fractional native skill. Crawler skills
 * keep their own ranks and practice in the crawler's props.
 */

#include "AppHdr.h"

#include "dsystem.h"

#include "act-iter.h"
#include "item-prop.h"
#include "message.h"
#include "mon-tentacle.h"
#include "mon-util.h"
#include "monster.h"
#include "player.h"
#include "skills.h"
#include "spl-util.h"
#include "stringutil.h"

#define PRANK_KEY     "dce_pskills"      // crawler skill id -> permanent rank
#define PRACTICE_KEY  "dce_practice"     // skill key -> practice towards next
#define FOUND_KEY     "dce_skill_found"  // skill key -> discovered
#define TAUGHT_KEY    "dce_taught"       // monster: skill key -> uses taught
#define GATE_KEY      "dce_practice_gate"// "key|turn|foe" seen this action
#define GATE_TURN_KEY "dce_practice_gate_turn"
#define FAILED_KEY    "dce_failed"       // context -> circumstances of failure
#define LESSON_KEY    "dce_lessons_had"  // "teacher|skill" -> lessons taken
#define IBONUS_KEY    "dce_pskill_bonus" // item: "id:n" crawler skill bonus
#define SPELLRANK_KEY "dce_spell_prof"   // "spell:<name>" -> proficiency rank

namespace
{
    struct pskill_def
    {
        const char *id;
        const char *name;
        int attr;          // governing attribute
        const char *use;
    };
}

// Specification 01 roster: Athletics (martial), then practical and social.
static const vector<pskill_def> pskills =
{
    { "athletics",   "Athletics",           DCE_STR,
      "Holding your ground against shoves; breaking free of restraints." },
    { "medicine",    "Medicine",            DCE_INT,
      "Field dressings, antidotes and treating the wounded." },
    { "engineering", "Engineering",         DCE_INT,
      "Mechanical repair of doors, machinery and equipment. Uses scrap." },
    { "electronics", "Electronics",         DCE_INT,
      "Bypassing electrical locks, panels and devices." },
    { "trap_handling", "Trap Handling",     DCE_DEX,
      "Placing, disarming and recovering traps." },
    { "explosives",  "Explosives Handling", DCE_INT,
      "Charge damage and trigger choice." },
    { "salvaging",   "Salvaging",           DCE_INT,
      "Scrap and parts from wrecks and devices." },
    { "harvesting",  "Harvesting",          DCE_DEX,
      "Hide, bone, chitin, spores and meat from corpses." },
    { "cooking",     "Cooking",             DCE_INT,
      "Cooked rations and treats at a cooking facility." },
    { "animal_handling", "Animal Handling", DCE_CHA,
      "Reading, feeding, calming and bonding animals." },
    { "conversation", "Conversation",       DCE_CHA,
      "Information, directions, assistance and leads." },
    { "negotiation", "Negotiation",         DCE_CHA,
      "Prices, tolls, passage, contracts and ceasefires." },
    { "deception",   "Deception",           DCE_CHA,
      "False claims, bluffs and misdirection." },
    { "intimidation", "Intimidation",       DCE_CHA,
      "Threats for retreat, passage or surrender (Str or Cha)." },
    { "performance", "Performance",         DCE_CHA,
      "Distraction and encouragement." },
    { "instruction", "Instruction",         DCE_INT,
      "Getting more out of lessons; teaching others." },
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

bool dce_is_pskill(const string &id)
{
    return _pskill(id) != nullptr;
}

string dce_pskill_name(const string &id)
{
    const pskill_def *p = _pskill(id);
    return p ? p->name : id;
}

string dce_pskill_use(const string &id)
{
    const pskill_def *p = _pskill(id);
    return p ? p->use : "";
}

int dce_pskill_attr(const string &id)
{
    const pskill_def *p = _pskill(id);
    return p ? p->attr : DCE_INT;
}

int dce_skill_need(int rank)
{
    return 12 + 8 * rank + 2 * rank * rank;
}

int dce_skill_cap()
{
    return you.props.exists("dce_skill_cap_20") ? 20 : 15;
}

int dce_pskill_rank(const string &id)
{
    if (!you.props.exists(PRANK_KEY))
        return 0;
    const CrawlHashTable &h = you.props[PRANK_KEY].get_table();
    return h.exists(id) ? h[id].get_int() : 0;
}

/// Crawler-skill bonus from worn equipment ("id:n" on the item).
int dce_pskill_bonus(const string &id)
{
    int total = 0;
    for (const player_equip_entry &e : you.equipment.items)
    {
        if (e.melded || e.is_overflow || e.item < 0)
            continue;
        const item_def &it = e.get_item();
        if (!it.defined() || !it.props.exists(IBONUS_KEY))
            continue;
        const vector<string> parts
            = split_string(":", it.props[IBONUS_KEY].get_string());
        if (parts.size() == 2 && parts[0] == id)
            total += atoi(parts[1].c_str());
    }
    return total;
}

void dce_set_item_pskill_bonus(item_def &item, const string &id, int n)
{
    item.props[IBONUS_KEY] = make_stringf("%s:%d", id.c_str(), n);
}

/// Effective rank: permanent + equipment, capped.
int dce_pskill(const string &id)
{
    return min(dce_skill_cap(), dce_pskill_rank(id) + dce_pskill_bonus(id));
}

static int _progress(const string &key)
{
    if (!you.props.exists(PRACTICE_KEY))
        return 0;
    const CrawlHashTable &h = you.props[PRACTICE_KEY].get_table();
    return h.exists(key) ? h[key].get_int() : 0;
}

static void _set_progress(const string &key, int p)
{
    you.props[PRACTICE_KEY].get_table()[key] = max(0, p);
}

static bool _is_spell_key(const string &key)
{
    return starts_with(key, "spell:");
}

static skill_type _native(const string &key)
{
    return _pskill(key) || _is_spell_key(key) ? SK_NONE : str_to_skill(key);
}

static int _spell_rank(const string &key)
{
    if (!you.props.exists(SPELLRANK_KEY))
        return 0;
    const CrawlHashTable &h = you.props[SPELLRANK_KEY].get_table();
    return h.exists(key) ? h[key].get_int() : 0;
}

static int _rank(const string &key)
{
    const skill_type sk = _native(key);
    if (sk != SK_NONE)
        return you.skills[sk];
    return _is_spell_key(key) ? _spell_rank(key) : dce_pskill_rank(key);
}

static string _display_name(const string &key)
{
    const skill_type sk = _native(key);
    if (sk != SK_NONE)
        return skill_name(sk);
    if (_is_spell_key(key))
        return key.substr(6);
    return dce_pskill_name(key);
}

/// Native skill points follow practice: rank plus the fraction practised.
static void _sync_native(skill_type sk)
{
    const int rank = you.skills[sk];
    if (rank >= MAX_SKILL_LEVEL)
        return;
    const int need = dce_skill_need(rank);
    const int lo = skill_exp_needed(rank, sk);
    const int hi = skill_exp_needed(rank + 1, sk);
    const int p = min(_progress(skill_name(sk)), need - 1);
    you.skill_points[sk] = lo + (hi - lo) * p / need;
    you.redraw_experience = true;
}

static void _set_rank(const string &key, int rank)
{
    const skill_type sk = _native(key);
    if (sk != SK_NONE)
    {
        rank = min(rank, (int)MAX_SKILL_LEVEL);
        you.skill_points[sk] = skill_exp_needed(rank, sk);
        check_skill_level_change(sk, false);
        _sync_native(sk);
        you.redraw_armour_class = true;
        you.redraw_evasion = true;
        you.wield_change = true;
        return;
    }
    you.props[_is_spell_key(key) ? SPELLRANK_KEY : PRANK_KEY].get_table()[key]
        = max(0, min(20, rank));
}

bool dce_skill_discovered(const string &key)
{
    if (_rank(key) > 0)
        return true;
    return you.props.exists(FOUND_KEY)
           && you.props[FOUND_KEY].get_table().exists(key);
}

static void _mark_found(const string &key)
{
    you.props[FOUND_KEY].get_table()[key] = true;
    const skill_type sk = _native(key);
    if (sk != SK_NONE)
        you.should_show_skill.set(sk);
}

/// Starting ranks (occupations): no messages, no milestones.
void dce_pskill_set(const string &key, int rank)
{
    _set_rank(key, rank);
    _set_progress(key, 0);
    if (rank > 0)
        _mark_found(key);
}

static void _discover(const string &key)
{
    if (dce_skill_discovered(key) || _is_spell_key(key))
        return;
    _mark_found(key);
    mprf(MSGCH_INTRINSIC_GAIN, "[SYSTEM] New skill discovered: %s.",
         _display_name(key).c_str());
}

/// Add practice to any skill (native skill name or crawler skill id).
/// Returns true if it gained a rank.
bool dce_add_practice(const string &key, int amount)
{
    if (amount <= 0 || !dce_use_based_skills())
        return false;
    const skill_type sk = _native(key);
    if (sk == SK_NONE && !_pskill(key) && !_is_spell_key(key))
        return false;
    if (sk != SK_NONE && is_useless_skill(sk))
        return false;
    _discover(key);
    int rank = _rank(key);
    if (rank >= dce_skill_cap())
        return false;
    int p = _progress(key) + amount;
    const int start = rank;
    while (rank < dce_skill_cap() && p >= dce_skill_need(rank))
        p -= dce_skill_need(rank++);
    if (rank >= dce_skill_cap())
        p = 0;
    _set_progress(key, p);
    if (rank != start)
    {
        _set_rank(key, rank);
        if (_is_spell_key(key))
        {
            mprf(MSGCH_INTRINSIC_GAIN, "Your proficiency with %s increases "
                 "to rank %d!", _display_name(key).c_str(), rank);
        }
        else if (sk == SK_NONE)
        {
            mprf(MSGCH_INTRINSIC_GAIN, "Your %s skill increases to rank %d!",
                 dce_pskill_name(key).c_str(), rank);
        }
        if (!_is_spell_key(key))
            for (int r = start + 1; r <= rank; ++r)
                dsys_skill_milestone(_display_name(key), r);
    }
    else if (sk != SK_NONE)
        _sync_native(sk);
    return rank != start;
}

/// A skill potion: permanent ranks, keeping the proportion practised.
bool dce_skill_gain_rank(const string &key, int ranks)
{
    int rank = _rank(key);
    if (rank >= dce_skill_cap())
        return false;
    _discover(key);
    const int start = rank;
    int p = _progress(key);
    for (int i = 0; i < ranks && rank < dce_skill_cap(); ++i)
    {
        p = p * dce_skill_need(rank + 1) / dce_skill_need(rank);
        ++rank;
    }
    _set_progress(key, rank >= dce_skill_cap() ? 0 : p);
    _set_rank(key, rank);
    for (int r = start + 1; r <= rank; ++r)
        dsys_skill_milestone(_display_name(key), r);
    return true;
}

string dce_skill_progress_text(const string &key)
{
    const int rank = _rank(key);
    if (rank >= dce_skill_cap())
        return "max";
    return make_stringf("%d/%d", _progress(key), dce_skill_need(rank));
}

vector<pair<string, string>> dce_pskill_lines(bool all)
{
    vector<pair<string, string>> out;
    for (const auto &p : pskills)
    {
        if (!all && !dce_skill_discovered(p.id))
            continue;
        const int bonus = dce_pskill_bonus(p.id);
        string line = make_stringf("%s %d", p.name, dce_pskill_rank(p.id));
        if (bonus)
            line += make_stringf(" (%+d worn = %d)", bonus, dce_pskill(p.id));
        line += make_stringf(" [%s]", dce_skill_progress_text(p.id).c_str());
        out.emplace_back(line, p.use);
    }
    return out;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

/// 70 + 5 x (attribute - 10) + 6 x skill - difficulty + modifiers, 5..95.
int dce_check_chance(const string &skill, int difficulty, int mods, int attr)
{
    if (attr < 0)
        attr = dce_pskill_attr(skill);
    const int a = dce_attr_effective(attr);
    const int c = 70 + 5 * (a - 10) + 6 * dce_pskill(skill) - difficulty + mods;
    return max(5, min(95, c));
}

const char *dce_likelihood(int chance)
{
    return chance >= 80 ? "very likely"
         : chance >= 60 ? "likely"
         : chance >= 40 ? "uncertain"
         : chance >= 20 ? "unlikely"
                        : "very unlikely";
}

static string _circumstances(const string &skill, int mods, int attr)
{
    if (attr < 0)
        attr = dce_pskill_attr(skill);
    return make_stringf("%d/%d/%d", dce_pskill(skill),
                        dce_attr_effective(attr), mods);
}

/// Has this exact attempt already failed, with nothing changed since?
bool dce_check_blocked(const string &context, const string &skill, int mods,
                       int attr)
{
    if (context.empty() || !you.props.exists(FAILED_KEY))
        return false;
    const CrawlHashTable &h = you.props[FAILED_KEY].get_table();
    return h.exists(context)
           && h[context].get_string() == _circumstances(skill, mods, attr);
}

/// Roll a contested practical or social check and award practice:
/// success 4 (+2 when the unmodified chance was 50% or less), failure 1 if
/// it cost or risked something. A failure is remembered against context.
bool dce_check(const string &skill, int difficulty, int mods,
               const string &context, bool costly, int attr)
{
    const int chance = dce_check_chance(skill, difficulty, mods, attr);
    const int unmodified = dce_check_chance(skill, difficulty, 0, attr);
    const bool ok = x_chance_in_y(chance, 100);
    if (ok)
    {
        dce_add_practice(skill, 4 + (unmodified <= 50 ? 2 : 0));
        if (you.props.exists(FAILED_KEY))
            you.props[FAILED_KEY].get_table().erase(context);
    }
    else
    {
        if (costly)
            dce_add_practice(skill, 1);
        if (!context.empty())
        {
            you.props[FAILED_KEY].get_table()[context]
                = _circumstances(skill, mods, attr);
        }
    }
    return ok;
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------

int dce_lessons_taken(const string &teacher, const string &key)
{
    if (!you.props.exists(LESSON_KEY))
        return 0;
    const CrawlHashTable &h = you.props[LESSON_KEY].get_table();
    const string k = teacher + "|" + key;
    return h.exists(k) ? h[k].get_int() : 0;
}

/// A formal lesson: 12 practice, +5% per Instruction rank (rounded down).
/// At most two per skill per teacher. Returns the practice gained.
int dce_take_lesson(const string &teacher, const string &key)
{
    const int had = dce_lessons_taken(teacher, key);
    if (had >= 2)
        return 0;
    you.props[LESSON_KEY].get_table()[teacher + "|" + key] = had + 1;
    const int amount = 12 * (100 + 5 * dce_pskill("instruction")) / 100;
    dce_add_practice(key, amount);
    return amount;
}

// ---------------------------------------------------------------------------
// Use-based progression of native skills
// ---------------------------------------------------------------------------

bool dce_use_based_skills()
{
    return dce_attributes_active();
}

static const actor *practice_foe = nullptr;
static bool practice_defence = false;

void dce_set_practice_foe(const actor *foe, bool defending)
{
    practice_foe = foe;
    practice_defence = defending;
}

/// Something worth practising against: a hostile, dangerous creature.
bool dce_meaningful_foe(const monster &m)
{
    if (!m.alive() || m.wont_attack() || m.neutral() || m.is_firewood()
        || mons_is_tentacle_or_tentacle_segment(m.type)
        || mons_is_projectile(m))
    {
        return false;
    }
    return mons_has_attacks(m) || m.has_spells();
}

/// For actions without an explicit target (casting, evoking, sneaking):
/// the most dangerous hostile in sight.
static const monster *_visible_foe()
{
    const monster *best = nullptr;
    int best_threat = -1;
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
    {
        if (!dce_meaningful_foe(**mi))
            continue;
        const int t = mons_threat_level(**mi);
        if (t > best_threat)
            best = *mi, best_threat = t;
    }
    return best;
}

static bool _is_boss(const monster &m)
{
    return m.props.exists("dce_boss_rank") || mons_is_unique(m.type);
}

/// Practice from one action against one foe, within the foe's limit
/// (12 uses per skill, 36 for a boss) and once per action.
bool dce_practice_against(const string &key, const monster *foe, bool defence)
{
    if (!foe || !dce_meaningful_foe(*foe))
        return false;
    const string gate = make_stringf("%s|%d", key.c_str(),
                                     defence ? (int)foe->mid : 0);
    if (!you.props.exists(GATE_KEY)
        || !you.props.exists(GATE_TURN_KEY)
        || you.props[GATE_TURN_KEY].get_int() != you.num_turns)
    {
        // new_table() hands back an existing table as it is: empty it.
        you.props[GATE_KEY].get_table().clear();
        you.props[GATE_TURN_KEY] = you.num_turns;
    }
    CrawlHashTable &seen = you.props[GATE_KEY].get_table();
    if (seen.exists(gate))
        return false;
    seen[gate] = true;

    monster &m = *const_cast<monster *>(foe);
    CrawlHashTable &taught = m.props[TAUGHT_KEY].get_table();
    const int used = taught.exists(key) ? taught[key].get_int() : 0;
    if (used >= (_is_boss(m) ? 36 : 12))
        return false;
    taught[key] = used + 1;
    dce_add_practice(key, 1);
    return true;
}

/// exercise() for survivors (skills.cc).
void dce_practice_native(skill_type sk, int deg)
{
    if (deg <= 0 || is_useless_skill(sk))
        return;
    const monster *foe = practice_foe ? practice_foe->as_monster() : nullptr;
    if (practice_foe && !foe)
        return;
    if (!foe)
    {
        // Defence only trains against real attacks, which name their foe.
        if (sk == SK_ARMOUR || sk == SK_DODGING || sk == SK_SHIELDS)
            return;
        foe = _visible_foe();
    }
    dce_practice_against(skill_name(sk), foe, practice_defence);
}

// ---------------------------------------------------------------------------
// Individual spell proficiency
// ---------------------------------------------------------------------------

static string _spell_key(spell_type spell)
{
    return string("spell:") + spell_title(spell);
}

int dce_spell_rank(spell_type spell)
{
    return _spell_rank(_spell_key(spell));
}

string dce_spell_progress_text(spell_type spell)
{
    return dce_skill_progress_text(_spell_key(spell));
}

/// A successful cast with a real foe in sight practises the spell itself.
void dce_spell_practice(spell_type spell)
{
    if (!dce_use_based_skills())
        return;
    const monster *foe = practice_foe ? practice_foe->as_monster() : nullptr;
    if (!foe)
        foe = _visible_foe();
    dce_practice_against(_spell_key(spell), foe, false);
}
