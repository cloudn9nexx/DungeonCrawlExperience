/**
 * @file
 * @brief The crawler: an Earth survivor's attributes, prior life, banked
 *        attribute points, and the race and class earned at the guild.
 *
 * Every crawler in the campaign starts as a human from Earth, with the body
 * and habits of the life they were taken from (their occupation). They have
 * five attributes: Strength, Dexterity and Intelligence are the engine's own
 * stats; Constitution and Charisma live here. Each experience level banks
 * three attribute points; spending them opens with the guild's race and
 * class registration (or earlier, through an exceptional reward).
 *
 * Attribute effects (DCE calibration; the source gives no exact formulas):
 *  - Intelligence: base mana, one point per point (get_real_mp).
 *  - Constitution: health (+1 per point above 10 per 3 levels, rounded),
 *    natural regeneration (5% per point), resistance to poison damage.
 *  - Strength: physical damage (the engine's own rule).
 *  - Dexterity: accuracy (the engine's own rule) and the speed of throwing
 *    and firing (2% per point above 10, at most 20%).
 *  - Charisma: shop prices (2% per point from 10, at most 20%), how hurt a
 *    hostile animal must be before a treat calms it, and how many companions
 *    can be kept (one more per 4 points above 10).
**/

#include "AppHdr.h"

#include "dsystem.h"

#include <algorithm>

#include "art-enum.h"
#include "artefact.h"
#include "coordit.h"
#include "env.h"
#include "item-name.h"
#include "item-prop.h"
#include "items.h"
#include "jobs.h"
#include "menu.h"
#include "message.h"
#include "mutation.h"
#include "ng-setup.h"
#include "player.h"
#include "player-equip.h"
#include "player-stats.h"
#include "prompt.h"
#include "scroller.h"
#include "random.h"
#include "shopping.h"
#include "english.h"
#include "skills.h"
#include "species.h"
#include "spl-book.h"
#include "spl-util.h"
#include "state.h"
#include "stringutil.h"
#include "traps.h"
#include "view.h"

#define ATTR_ON_KEY     "dce_attributes"
#define CON_KEY         "dce_con"
#define CHA_KEY         "dce_cha"
#define POINTS_KEY      "dce_attr_points"
#define ALLOC_KEY       "dce_attr_unlocked"
#define OCC_KEY         "dce_occupation"
#define CLASS_KEY       "dce_class"
#define RACE_KEY        "dce_race_chosen"
#define APT_KEY         "dce_class_apts"     // hash skill name -> bonus
#define TRAP_KILLS_KEY  "dce_trap_kills"
#define TRADES_KEY      "dce_trades"
#define TRADE_GOLD_KEY  "dce_trade_gold"
#define MARKET_KEY      "dce_market_trades"
#define ATTR_ITEM_KEY   "dce_attr_bonus"     // item: "con:2"
#define ATTR_TEMP_KEY   "dce_attr_temp"      // source -> "con:2:<expiry aut>"

bool dce_attributes_active()
{
    return you.props.exists(ATTR_ON_KEY);
}

static int _base_con()
{
    return you.props.exists(CON_KEY) ? you.props[CON_KEY].get_int() : 10;
}

static int _base_cha()
{
    return you.props.exists(CHA_KEY) ? you.props[CHA_KEY].get_int() : 10;
}

static const char *_attr_tag(int attr)
{
    static const char *tags[] = { "str", "dex", "con", "int", "cha" };
    return tags[attr];
}

/// Crawler attribute property on worn items (native stat() doesn't see it).
static int _attr_item_only(int attr)
{
    int total = 0;
    for (const player_equip_entry &e : you.equipment.items)
    {
        if (e.melded || e.is_overflow || e.item < 0)
            continue;
        const item_def &it = e.get_item();
        if (!it.defined() || !it.props.exists(ATTR_ITEM_KEY))
            continue;
        const vector<string> parts
            = split_string(":", it.props[ATTR_ITEM_KEY].get_string());
        if (parts.size() == 2 && parts[0] == _attr_tag(attr))
            total += atoi(parts[1].c_str());
    }
    return total;
}

/// Permanent base value of an attribute.
int dce_attr_base(int attr)
{
    switch (attr)
    {
    case DCE_STR: return you.base_stats[STAT_STR];
    case DCE_INT: return you.base_stats[STAT_INT];
    case DCE_DEX: return you.base_stats[STAT_DEX];
    case DCE_CON: return _base_con();
    default:      return _base_cha();
    }
}

/// From worn equipment: native stat egos, rings and artefacts for Str, Dex
/// and Int; the crawler attribute property ("con:2") for any attribute.
int dce_attr_equipment(int attr)
{
    int total = 0;
    for (const player_equip_entry &e : you.equipment.items)
    {
        if (e.melded || e.is_overflow || e.item < 0)
            continue;
        const item_def &it = e.get_item();
        if (!it.defined() || !it.props.exists(ATTR_ITEM_KEY))
            continue;
        const vector<string> parts
            = split_string(":", it.props[ATTR_ITEM_KEY].get_string());
        if (parts.size() == 2 && parts[0] == _attr_tag(attr))
            total += atoi(parts[1].c_str());
    }
    switch (attr)
    {
    case DCE_STR:
        total += 3 * you.wearing_ego(OBJ_ARMOUR, SPARM_STRENGTH)
                 + you.wearing_jewellery(RING_STRENGTH)
                 + you.scan_artefacts(ARTP_STRENGTH);
        break;
    case DCE_INT:
        total += 3 * you.wearing_ego(OBJ_ARMOUR, SPARM_INTELLIGENCE)
                 + you.wearing_jewellery(RING_INTELLIGENCE)
                 + you.scan_artefacts(ARTP_INTELLIGENCE);
        break;
    case DCE_DEX:
        total += 3 * you.wearing_ego(OBJ_ARMOUR, SPARM_DEXTERITY)
                 + you.wearing_jewellery(RING_DEXTERITY)
                 + you.scan_artefacts(ARTP_DEXTERITY);
        break;
    default:
        break;
    }
    return total;
}

static int _attr_timed(int attr)
{
    int total = 0;
    if (!you.props.exists(ATTR_TEMP_KEY))
        return 0;
    const CrawlHashTable &h = you.props[ATTR_TEMP_KEY].get_table();
    for (const auto &kv : h)
    {
        const vector<string> parts = split_string(":", kv.second.get_string());
        if (parts.size() == 3 && parts[0] == _attr_tag(attr)
            && atoi(parts[2].c_str()) > you.elapsed_time)
        {
            total += atoi(parts[1].c_str());
        }
    }
    return total;
}

/// Timed Str/Int/Dex effects, which the native stat includes.
int dce_attr_timed_stat(int stat)
{
    return _attr_timed(stat == STAT_STR ? DCE_STR
                       : stat == STAT_INT ? DCE_INT : DCE_DEX);
}

/// Drop timed effects that have run out, and refresh what depended on them.
void dce_attr_expire()
{
    if (!you.props.exists(ATTR_TEMP_KEY))
        return;
    CrawlHashTable &h = you.props[ATTR_TEMP_KEY].get_table();
    vector<string> gone;
    for (const auto &kv : h)
    {
        const vector<string> parts = split_string(":", kv.second.get_string());
        if (parts.size() != 3 || atoi(parts[2].c_str()) <= you.elapsed_time)
            gone.push_back(kv.first);
    }
    if (gone.empty())
        return;
    for (const string &k : gone)
    {
        if (k == "estate_tax")
            mpr("Your thoughts are your own again.");
        h.erase(k);
    }
    you.redraw_stats.init(true);
    calc_hp();
    calc_mp();
}

/// Temporary effects (and, for Str/Dex/Int, forms and mutations).
int dce_attr_temporary(int attr)
{
    int total = 0;
    // Str/Int/Dex timed effects already sit in the native stat (below).
    if (attr != DCE_STR && attr != DCE_INT && attr != DCE_DEX
        && you.props.exists(ATTR_TEMP_KEY))
    {
        const CrawlHashTable &h = you.props[ATTR_TEMP_KEY].get_table();
        for (const auto &kv : h)
        {
            const vector<string> parts = split_string(":", kv.second.get_string());
            if (parts.size() == 3 && parts[0] == _attr_tag(attr)
                && atoi(parts[2].c_str()) > you.elapsed_time)
            {
                total += atoi(parts[1].c_str());
            }
        }
    }
    switch (attr)
    {
    case DCE_STR:
        return total + you.strength(false) - you.base_stats[STAT_STR]
               - dce_attr_equipment(attr) + _attr_item_only(attr);
    case DCE_INT:
        return total + you.intel(false) - you.base_stats[STAT_INT]
               - dce_attr_equipment(attr) + _attr_item_only(attr);
    case DCE_DEX:
        return total + you.dex(false) - you.base_stats[STAT_DEX]
               - dce_attr_equipment(attr) + _attr_item_only(attr);
    default:
        return total;
    }
}

/// A timed attribute effect; the same source doesn't stack with itself.
void dce_attr_add_temporary(int attr, int amount, int aut, const string &source)
{
    you.props[ATTR_TEMP_KEY].get_table()[source]
        = make_stringf("%s:%d:%d", _attr_tag(attr), amount,
                       you.elapsed_time + aut);
    you.redraw_stats.init(true);
    if (attr == DCE_CON)
        calc_hp();
    if (attr == DCE_INT)
        calc_mp();
}

int dce_attr_effective(int attr)
{
    if (attr == DCE_STR)
        return you.strength(false) + _attr_item_only(attr);
    if (attr == DCE_INT)
        return you.intel(false) + _attr_item_only(attr);
    if (attr == DCE_DEX)
        return you.dex(false) + _attr_item_only(attr);
    return max(1, dce_attr_base(attr) + dce_attr_equipment(attr)
                  + dce_attr_temporary(attr));
}

int dce_con()
{
    return dce_attr_effective(DCE_CON);
}

int dce_cha()
{
    return dce_attr_effective(DCE_CHA);
}

static void _set_attr(int attr, int delta)
{
    const int _base = dce_attr_base(attr);
    switch (attr)
    {
    case DCE_STR: modify_stat(STAT_STR, delta, true); break;
    case DCE_INT: modify_stat(STAT_INT, delta, true); break;
    case DCE_DEX: modify_stat(STAT_DEX, delta, true); break;
    case DCE_CON:
        you.props[CON_KEY] = max(1, _base + delta);
        calc_hp();
        break;
    case DCE_CHA:
        you.props[CHA_KEY] = max(1, _base + delta);
        break;
    }
    you.redraw_stats.init(true);
}

static int _attr_value(int attr)
{
    return dce_attr_base(attr);
}

static const char *_attr_name(int attr)
{
    static const char *names[] =
        { "Strength", "Dexterity", "Constitution", "Intelligence", "Charisma" };
    return names[attr];
}

static const char *_attr_abbr(int attr)
{
    static const char *names[] = { "Str", "Dex", "Con", "Int", "Cha" };
    return names[attr];
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

int dce_hp_bonus()
{
    if (!dce_attributes_active())
        return 0;
    const int c = dce_con() - 10;
    return c * (you.experience_level + 3) / 3;
}

/// Health at level 1 for a Constitution, shown before the game starts.
int dce_starting_hp_preview(int con)
{
    return 13 + (con - 10) * 4 / 3;
}

int dce_regen_percent()
{
    if (!dce_attributes_active())
        return 100;
    // Constitution, then any cooked-food bonus on top.
    return max(50, 100 + 5 * (dce_con() - 10))
           * (100 + dce_food_regen_bonus()) / 100;
}

int dce_poison_amount(int amount)
{
    if (!dce_attributes_active())
        return amount;
    return max(1, div_rand_round(amount * 10, max(5, dce_con())));
}

int dce_ranged_speed_percent()
{
    if (!dce_attributes_active())
        return 100;
    return 100 - min(20, max(0, 2 * (you.dex() - 10)));
}

/// Percentage applied to shop prices: buying, or the proceeds of selling.
int dce_price_percent(bool buying)
{
    if (!dce_attributes_active())
        return 100;
    const int cha = max(-20, min(20, 2 * (dce_cha() - 10)));
    const bool trader = dce_class() == "trader";
    if (buying)
        return (100 - cha) * (trader ? 75 : 100) / 100;
    return (100 + cha) * (trader ? 115 : 100) / 100;
}

/// How many companions can be kept at once.
int dce_companion_allowance()
{
    if (!dce_attributes_active())
        return 1;
    return 1 + max(0, (dce_cha() - 10) / 4);
}

/// Bonding: how hurt (percent of health left, at most) a hostile animal must
/// be before a treat calms it.
int dce_calm_threshold()
{
    return max(15, min(90, 33 + 2 * (dce_cha() - 10)
                              + 3 * dce_pskill("animal_handling")));
}

int dce_ac_percent()
{
    return dce_class() == "sapper" ? 110 : 100;
}

int dce_class_apt_bonus(skill_type sk)
{
    if (!you.props.exists(APT_KEY))
        return 0;
    const CrawlHashTable &h = you.props[APT_KEY].get_table();
    const string key = skill_name(sk);
    return h.exists(key) ? h[key].get_int() : 0;
}

// ---------------------------------------------------------------------------
// The survivor's prior life
// ---------------------------------------------------------------------------

namespace
{
    struct occupation_def
    {
        const char *id;
        const char *name;
        const char *desc;
        int attr[NUM_DCE_ATTRS];                 // suggested split (sums to 50)
        vector<pair<const char *, int>> skills;  // skill key -> starting rank
        const char *possessions;                 // shown at creation
    };
}

// What an ordinary person brings: a working life's practical knowledge and
// what was in their pockets, not a dungeon class (Specification 01).
// Attribute order: Str, Dex, Con, Int, Cha.
static const vector<occupation_def> occupations =
{
    { "warehouse", "Warehouse worker",
      "Lifting, stacking and taking apart whatever came off the truck.",
      { 13, 10, 12, 7, 8 }, { { "salvaging", 2 }, { "athletics", 2 } },
      "box cutter, work gloves" },
    { "cook", "Line cook",
      "Twelve-hour shifts on the line; you can break down a carcass and "
      "cook for forty.",
      { 10, 12, 11, 9, 8 }, { { "cooking", 3 }, { "harvesting", 1 } },
      "chef's knife" },
    { "paramedic", "Paramedic",
      "Calm under pressure and good with frightened people.",
      { 8, 10, 11, 12, 9 }, { { "medicine", 3 }, { "conversation", 1 } },
      "two medical dressings, two antidotes" },
    { "electrician", "Electrician",
      "Wiring, panels and machinery; you know what a live wire does.",
      { 10, 11, 9, 13, 7 }, { { "electronics", 3 }, { "engineering", 1 } },
      "heavy wrench, work gloves" },
    { "courier", "Bike courier",
      "Quick, wiry and used to dodging traffic.",
      { 9, 13, 12, 8, 8 }, { { "athletics", 2 }, { "Dodging", 2 } },
      "protective helmet" },
    { "instructor", "Martial arts instructor",
      "You taught kickboxing at a strip-mall gym.",
      { 12, 12, 11, 7, 8 }, { { "Unarmed Combat", 3 }, { "Fighting", 1 } },
      "nothing but your clothes" },
    { "guard", "Security guard",
      "A baton, a vest and a lot of practice looking like trouble.",
      { 12, 9, 12, 7, 10 },
      { { "Maces & Flails", 2 }, { "Armour", 1 }, { "intimidation", 1 } },
      "baton, protective vest" },
    { "pitcher", "Softball pitcher",
      "Weekend league ace. You put things where you want them.",
      { 11, 13, 10, 8, 8 }, { { "Throwing", 3 }, { "athletics", 1 } },
      "four softballs" },
    { "teacher", "Schoolteacher",
      "Twenty-eight teenagers at once: you can explain anything.",
      { 7, 8, 9, 13, 13 }, { { "conversation", 2 }, { "instruction", 2 } },
      "notebook" },
    { "vetnurse", "Veterinary nurse",
      "Animals trust you; you know how to calm them and treat them.",
      { 8, 9, 10, 12, 11 }, { { "animal_handling", 2 }, { "medicine", 2 } },
      "three bonding treats, one medical dressing" },
    { "mechanic", "Mechanic",
      "Engines, hydraulics and anything with bolts in it.",
      { 12, 11, 9, 11, 7 }, { { "engineering", 2 }, { "salvaging", 2 } },
      "heavy wrench, two scrap" },
    { "retail", "Retail worker",
      "Customers, returns, managers and the art of the deal.",
      { 9, 9, 9, 9, 14 }, { { "negotiation", 3 }, { "conversation", 1 } },
      "nothing but your clothes" },
    { "musician", "Musician",
      "Bars, weddings and holding a crowd's attention.",
      { 8, 12, 8, 10, 12 }, { { "performance", 3 }, { "conversation", 1 } },
      "nothing but your clothes" },
    { "civilian", "Ordinary civilian",
      "Nothing that would look good on a dungeon CV. Choose two things you "
      "were good at.",
      { 10, 10, 10, 10, 10 }, { }, "nothing but your clothes" },
};

// Earth skills an ordinary civilian may pick (two, at rank 2).
static const vector<const char *> civilian_skills =
{
    "medicine", "engineering", "electronics", "salvaging", "harvesting",
    "cooking", "animal_handling", "conversation", "negotiation", "deception",
    "intimidation", "performance", "instruction", "athletics",
    "Unarmed Combat", "Throwing", "Dodging", "Stealth", "Fighting",
};

static string _pending_occupation;
static vector<string> _pending_civilian;

static const occupation_def *_occupation(const string &id)
{
    for (const auto &o : occupations)
        if (id == o.id)
            return &o;
    return nullptr;
}

static string _skill_display(const string &key)
{
    return dce_is_pskill(key) ? dce_pskill_name(key) : key;
}

static string _attr_line(const int *attr)
{
    vector<string> parts;
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        parts.push_back(make_stringf("%s %d", _attr_abbr(a), attr[a]));
    return comma_separated_line(parts.begin(), parts.end(), " ", " ");
}

static int _pending_alloc[NUM_DCE_ATTRS];

static vector<pair<string, int>> _occupation_skill_list(const occupation_def &o)
{
    vector<pair<string, int>> out;
    for (const auto &p : o.skills)
        out.emplace_back(p.first, p.second);
    if (string(o.id) == "civilian")
        for (const string &k : _pending_civilian)
            out.emplace_back(k, 2);
    return out;
}

static string _occupation_skills(const occupation_def &o)
{
    vector<string> sk;
    for (const auto &p : _occupation_skill_list(o))
        sk.push_back(make_stringf("%s %d", _skill_display(p.first).c_str(), p.second));
    if (string(o.id) == "civilian" && _pending_civilian.empty())
        sk.push_back("two skills of your choice at 2");
    return comma_separated_line(sk.begin(), sk.end(), ", ", ", ");
}

// Starting attributes: 50 points, each 6-14 at creation (Specification 01).
static const int START_TOTAL = 50, START_MIN = 6, START_MAX = 14;

static const char *attr_effect_text[] =
{
    "melee, unarmed and thrown damage; holding your ground",
    "accuracy, evasion, firing speed, traps and fine work",
    "health, natural recovery, poison",
    "mana (one point each), spells, technical knowledge",
    "prices, persuasion, animals, how many companions",
};

/// Distributing the 50 starting points, from the occupation's suggestion.
/// false if cancelled.
static bool _choose_starting_attributes(const occupation_def &o)
{
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        _pending_alloc[a] = o.attr[a];
    while (true)
    {
        int left = START_TOTAL;
        for (int a = 0; a < NUM_DCE_ATTRS; ++a)
            left -= _pending_alloc[a];
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry(make_stringf(
            "%s. Place %d more attribute point%s (a-e add, A-E take back, "
            "z or Enter when done).", o.name, left, left == 1 ? "" : "s"),
            MEL_TITLE));
        menu.add_entry(new MenuEntry(make_stringf(
            "  <darkgrey>%d points across five attributes, each %d-%d; an "
            "ordinary person has 10 in each. Your working life suggested "
            "this split.</darkgrey>", START_TOTAL, START_MIN, START_MAX),
            MEL_SUBTITLE));
        for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        {
            MenuEntry *me = new MenuEntry(make_stringf(
                "%-12s %2d <darkgrey>- %s</darkgrey>", _attr_name(a),
                _pending_alloc[a], attr_effect_text[a]), MEL_ITEM, 1, 'a' + a);
            me->add_hotkey('A' + a);
            menu.add_entry(me);
        }
        menu.add_entry(new MenuEntry(left ? "Done (points must all be placed)"
                                          : "<white>Done</white>",
                                     MEL_ITEM, 1, 'z'));
        int pressed = 0;
        menu.on_single_selection = [&pressed](const MenuEntry &sel)
        {
            pressed = sel.hotkeys[0];
            return false;
        };
        menu.f_keyfilter = [&pressed](int keyin)
        {
            if (keyin >= 'A' && keyin < 'A' + NUM_DCE_ATTRS
                || keyin == CK_ENTER || keyin == '\n' || keyin == '\r'
                || keyin == 'z')
            {
                if (keyin == '\n' || keyin == '\r')
                    keyin = CK_ENTER;
                pressed = keyin;
                return (int) CK_ESCAPE;
            }
            return keyin;
        };
        menu.show();
        if (crawl_state.seen_hups)
            return false;
        if (pressed >= 'a' && pressed < 'a' + NUM_DCE_ATTRS)
        {
            int &v = _pending_alloc[pressed - 'a'];
            if (left > 0 && v < START_MAX)
                ++v;
        }
        else if (pressed >= 'A' && pressed < 'A' + NUM_DCE_ATTRS)
        {
            int &v = _pending_alloc[pressed - 'A'];
            if (v > START_MIN)
                --v;
        }
        else if ((pressed == CK_ENTER || pressed == 'z') && !left)
            return true;
        else if (!pressed)
            return false;   // escape: back to the occupation list
    }
}

/// Ordinary civilian: two eligible Earth skills at rank 2.
static bool _choose_civilian_skills()
{
    _pending_civilian.clear();
    while (_pending_civilian.size() < 2)
    {
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry(make_stringf(
            "What were you good at? Choose %s skill (rank 2).",
            _pending_civilian.empty() ? "a" : "a second"), MEL_TITLE));
        int key = 'a';
        vector<string> keys;
        for (const char *k : civilian_skills)
        {
            if (find(_pending_civilian.begin(), _pending_civilian.end(), k)
                != _pending_civilian.end())
            {
                continue;
            }
            const string use = dce_is_pskill(k) ? dce_pskill_use(k) : "";
            menu.add_entry(new MenuEntry(make_stringf("%-16s <darkgrey>%s</darkgrey>",
                _skill_display(k).c_str(), use.c_str()), MEL_ITEM, 1, key++));
            keys.push_back(k);
        }
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
            return false;
        _pending_civilian.push_back(keys[sel[0]->hotkeys[0] - 'a']);
    }
    return true;
}

/// Last look before the dungeon: attributes, skills and possessions.
namespace
{
    /// The review screen: y/Enter begins, n/Escape goes back.
    class _review_scroller : public formatted_scroller
    {
    public:
        _review_scroller() : formatted_scroller(FS_EASY_EXIT) {}
        int result = 0;
    protected:
        maybe_bool process_key(int k) override
        {
            if (k == 'y' || k == 'Y' || k == CK_ENTER || k == '\n' || k == '\r')
                result = 1;
            else if (k == 'n' || k == 'N' || k == CK_ESCAPE)
                result = -1;
            if (result)
                return false;
            return formatted_scroller::process_key(k);
        }
    };
}

static bool _review_start(const occupation_def &o)
{
    string text = make_stringf("<white>%s</white>  <darkgrey>Human. Class: "
        "Unassigned.</darkgrey>\n\n", o.name);
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
    {
        text += make_stringf("  %-13s %2d  <darkgrey>%s</darkgrey>\n",
                             _attr_name(a), _pending_alloc[a], attr_effect_text[a]);
    }
    text += make_stringf("\n  Health %d, mana %d.\n",
        dce_starting_hp_preview(_pending_alloc[DCE_CON]), _pending_alloc[DCE_INT]);
    text += make_stringf("\n<white>Skills</white>  %s\n", _occupation_skills(o).c_str());
    text += make_stringf("<white>Carrying</white>  everyday clothes; %s\n",
                         o.possessions);
    text += "\n<darkgrey>Every level brings three attribute points, banked until "
            "you can register a race and class. Skills grow by using them.</darkgrey>\n"
            "\nEnter or y: begin.  Escape or n: go back.";
    while (true)
    {
        _review_scroller fs;
        int &result = fs.result;
        fs.add_formatted_string(formatted_string::parse_string(text));
        fs.show();
        if (crawl_state.seen_hups)
            return false;
        if (result)
            return result > 0;
        return false;
    }
}

/// New game: who were you before the dungeon? (newgame.cc)
bool dce_choose_occupation()
{
    while (true)
    {
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry("Before the dungeon took you, you were a...",
                                     MEL_TITLE));
        int key = 'a';
        for (const auto &o : occupations)
        {
            menu.add_entry(new MenuEntry(make_stringf("%s <darkgrey>- %s</darkgrey>",
                o.name, o.desc), MEL_ITEM, 1, key++));
            menu.add_entry(new MenuEntry(make_stringf(
                "      <lightgrey>%s; %s; %s</lightgrey>",
                _attr_line(o.attr).c_str(), _occupation_skills(o).c_str(),
                o.possessions), MEL_SUBTITLE));
        }
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
        {
            if (crawl_state.seen_hups)
                return false;
            continue;
        }
        const occupation_def &o = occupations[sel[0]->hotkeys[0] - 'a'];
        _pending_civilian.clear();
        if (string(o.id) == "civilian" && !_choose_civilian_skills())
            continue;
        if (!_choose_starting_attributes(o))
            continue;
        if (!_review_start(o))
            continue;
        _pending_occupation = o.id;
        return true;
    }
}

static void _named(item_def *it, const char *name)
{
    if (it)
        it->props["dce_name"] = name;
}

/// Character setup for a survivor (ng-setup.cc, give_items_skills).
void dce_apply_occupation()
{
    if (_pending_occupation.empty())
    {
        // No menu (a scripted start): an ordinary civilian at 10 each.
        _pending_occupation = "civilian";
        for (int a = 0; a < NUM_DCE_ATTRS; ++a)
            _pending_alloc[a] = 10;
    }
    const occupation_def *o = _occupation(_pending_occupation);
    _pending_occupation.clear();
    ASSERT(o);

    you.props[ATTR_ON_KEY] = true;
    you.props[OCC_KEY] = o->id;
    you.props[CON_KEY] = _pending_alloc[DCE_CON];
    you.props[CHA_KEY] = _pending_alloc[DCE_CHA];
    you.base_stats[STAT_STR] = _pending_alloc[DCE_STR];
    you.base_stats[STAT_INT] = _pending_alloc[DCE_INT];
    you.base_stats[STAT_DEX] = _pending_alloc[DCE_DEX];
    you.props[POINTS_KEY] = 0;

    // Prior experience only: no job skills, nothing from the dungeon yet.
    for (int sk = SK_FIRST_SKILL; sk < NUM_SKILLS; ++sk)
    {
        you.skills[sk] = 0;
        you.skill_points[sk] = 0;
        you.training[sk] = TRAINING_DISABLED;
    }
    for (const auto &p : _occupation_skill_list(*o))
        dce_pskill_set(p.first, p.second);
    _pending_civilian.clear();

    // Whatever they were wearing when they were taken: plain clothes.
    for (item_def &item : you.inv)
        if (item.defined() && item.is_type(OBJ_ARMOUR, ARM_ROBE))
            item.props["dce_name"] = "everyday clothes";

    const string id = o->id;
    string supplies;
    if (id == "warehouse")
    {
        _named(newgame_make_item(OBJ_WEAPONS, WPN_DAGGER), "box cutter");
        _named(newgame_make_item(OBJ_ARMOUR, ARM_GLOVES), "work gloves");
    }
    else if (id == "cook")
        _named(newgame_make_item(OBJ_WEAPONS, WPN_DAGGER), "chef's knife");
    else if (id == "paramedic")
        supplies = "dressing:2,antidote:2";
    else if (id == "electrician")
    {
        _named(newgame_make_item(OBJ_WEAPONS, WPN_CLUB), "heavy wrench");
        _named(newgame_make_item(OBJ_ARMOUR, ARM_GLOVES), "work gloves");
    }
    else if (id == "courier")
        _named(newgame_make_item(OBJ_ARMOUR, ARM_HELMET), "protective helmet");
    else if (id == "guard")
    {
        _named(newgame_make_item(OBJ_WEAPONS, WPN_CLUB), "baton");
        item_def *vest = newgame_make_item(OBJ_ARMOUR, ARM_LEATHER_ARMOUR);
        _named(vest, "protective vest");
        // On duty when taken: the vest is worn, the everyday clothes packed.
        item_def *worn = you.body_armour();
        if (vest && worn && worn != vest)
        {
            unequip_item(*worn, false, true);
            autoequip_item(*vest);
        }
    }
    else if (id == "pitcher")
    {
        item_def *balls = newgame_make_item(OBJ_MISSILES, MI_DART, 4);
        if (balls)
        {
            balls->props["dce_name"] = "softball";
            balls->props["dce_name_plural"] = "softballs";
        }
    }
    else if (id == "teacher")
        supplies = "notebook:1";
    else if (id == "vetnurse")
    {
        you.props["dce_occ_treats"] = true;
        supplies = "dressing:1";
    }
    else if (id == "mechanic")
    {
        _named(newgame_make_item(OBJ_WEAPONS, WPN_CLUB), "heavy wrench");
        you.props["dce_occ_materials"] = "scrap:2";
    }
    if (!supplies.empty())
        you.props["dce_occ_supplies"] = supplies;

    you.chr_class_name = "Unassigned";
}

/// Items that need the full game state (first turn).
void dce_occupation_first_turn()
{
    if (you.props.exists("dce_occ_treats"))
    {
        you.props.erase("dce_occ_treats");
        item_def treats = dce_make_treat(3);
        if (!dce_merge_into_pack(treats, true) && !move_item_to_inv(treats, true))
            copy_item_to_grid(treats, you.pos());
    }
    if (you.props.exists("dce_occ_materials"))
    {
        for (const string &m : split_string(",", you.props["dce_occ_materials"].get_string()))
        {
            const auto parts = split_string(":", m);
            if (parts.size() == 2)
                dce_add_material(parts[0], atoi(parts[1].c_str()));
        }
        you.props.erase("dce_occ_materials");
    }
    if (you.props.exists("dce_occ_supplies"))
    {
        for (const string &m : split_string(",", you.props["dce_occ_supplies"].get_string()))
        {
            const auto parts = split_string(":", m);
            if (parts.size() == 2)
                dce_give_supply(parts[0], atoi(parts[1].c_str()));
        }
        you.props.erase("dce_occ_supplies");
    }
}


string dce_occupation_name()
{
    if (!you.props.exists(OCC_KEY))
        return "";
    const occupation_def *o = _occupation(you.props[OCC_KEY].get_string());
    return o ? o->name : "";
}

// ---------------------------------------------------------------------------
// Banked attribute points
// ---------------------------------------------------------------------------

int dce_attribute_points()
{
    return you.props.exists(POINTS_KEY) ? you.props[POINTS_KEY].get_int() : 0;
}

bool dce_allocation_unlocked()
{
    return you.props.exists(ALLOC_KEY);
}

void dce_unlock_allocation(const string &why)
{
    if (!dce_attributes_active() || dce_allocation_unlocked())
        return;
    you.props[ALLOC_KEY] = why;
    mprf(MSGCH_INTRINSIC_GAIN, "You can now spend attribute points (%d banked): "
         "use the Allocate Attributes ability.", dce_attribute_points());
    dce_guide_topic("attributes");
}

/// Level gained: three points into the bank (instead of the engine's
/// periodic stat prompt).
void dce_level_gained()
{
    if (!dce_attributes_active())
        return;
    you.props[POINTS_KEY] = dce_attribute_points() + 3;
    if (dce_allocation_unlocked())
        mprf(MSGCH_INTRINSIC_GAIN, "You gain 3 attribute points (%d to spend).",
             dce_attribute_points());
    else
        mprf(MSGCH_INTRINSIC_GAIN, "3 attribute points are banked (%d). You can "
             "spend them once you register with the guild.",
             dce_attribute_points());
}

bool dce_can_allocate()
{
    return dce_attributes_active() && dce_allocation_unlocked()
           && dce_attribute_points() > 0;
}

static string _attr_effect(int attr)
{
    switch (attr)
    {
    case DCE_STR: return "physical damage";
    case DCE_DEX: return "accuracy, evasion, throwing and firing speed";
    case DCE_CON: return make_stringf("health (+%d now), regeneration (%d%%), "
                                      "poison resistance", dce_hp_bonus(),
                                      dce_regen_percent());
    case DCE_INT: return make_stringf("base mana (%d now)", you.intel());
    default:      return make_stringf("prices (%d%%), calming animals, "
                                      "companions (%d)",
                                      dce_price_percent(true),
                                      dce_companion_allowance());
    }
}

bool dce_allocate_attributes()
{
    if (!dce_can_allocate())
    {
        mpr(dce_allocation_unlocked() ? "You have no attribute points to spend."
                                      : "You can't spend attribute points yet.");
        return false;
    }
    bool spent = false;
    while (dce_attribute_points() > 0)
    {
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry(make_stringf("Spend an attribute point "
                                                  "(%d left). Unspent points stay "
                                                  "banked.", dce_attribute_points()),
                                     MEL_TITLE));
        for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        {
            menu.add_entry(new MenuEntry(make_stringf("%s %d <darkgrey>- %s</darkgrey>",
                                         _attr_name(a), _attr_value(a),
                                         _attr_effect(a).c_str()),
                                         MEL_ITEM, 1, 'a' + a));
        }
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
            break;
        const int a = sel[0]->hotkeys[0] - 'a';
        if (a < 0 || a >= NUM_DCE_ATTRS)
            break;
        _set_attr(a, 1);
        you.props[POINTS_KEY] = dce_attribute_points() - 1;
        mprf(MSGCH_INTRINSIC_GAIN, "%s rises to %d.", _attr_name(a), _attr_value(a));
        spent = true;
    }
    calc_hp();
    calc_mp();
    return spent;
}

vector<pair<string, string>> dce_attribute_lines()
{
    vector<pair<string, string>> out;
    if (!dce_attributes_active())
        return out;
    out.emplace_back("Before the dungeon", dce_occupation_name());
    out.emplace_back("Attributes", make_stringf("Str %d, Dex %d, Con %d, Int %d, Cha %d",
                     you.strength(), you.dex(), dce_con(), you.intel(), dce_cha()));
    if (dce_attribute_points())
    {
        out.emplace_back("Attribute points", make_stringf("%d %s",
            dce_attribute_points(), dce_allocation_unlocked()
                ? "to spend (Allocate Attributes ability)"
                : "banked until you register with the guild"));
    }
    if (you.props.exists(CLASS_KEY))
        out.emplace_back("Class", you.chr_class_name);
    return out;
}

// ---------------------------------------------------------------------------
// Deeds the guild looks at
// ---------------------------------------------------------------------------

void dce_note_kill(const string &method, const monster &mons)
{
    if (method == "trap" || method == "device" && mons.props.exists("dsys_trap_hit"))
        you.props[TRAP_KILLS_KEY] = you.props[TRAP_KILLS_KEY].get_int() + 1;

    // A brawler's unarmed kills are paid for, more on deeper floors.
    if (method == "unarmed" && dce_class() == "brawler")
    {
        const int gold = 10 * max(1, dce_floor_here());
        you.add_gold(gold);
        mprf(MSGCH_GOD, "<cyan>The crowd you can't see pays out: %d gold.</cyan>",
             gold);
    }
}

void dce_note_trade(int gold, bool market)
{
    you.props[TRADES_KEY] = you.props[TRADES_KEY].get_int() + 1;
    you.props[TRADE_GOLD_KEY] = you.props[TRADE_GOLD_KEY].get_int() + gold;
    if (market)
        you.props[MARKET_KEY] = you.props[MARKET_KEY].get_int() + 1;
}

string dce_class()
{
    return you.props.exists(CLASS_KEY) ? you.props[CLASS_KEY].get_string() : "";
}

// ---------------------------------------------------------------------------
// Race and class options
// ---------------------------------------------------------------------------

namespace
{
    struct option_def
    {
        string id;
        string name;
        string summary;
        int attr[NUM_DCE_ATTRS] = { 0, 0, 0, 0, 0 };
        vector<pair<skill_type, int>> apts;
        vector<string> grants, limits, growth;
        vector<spell_type> library;
        job_type job = JOB_UNKNOWN;
        species_type species = SP_UNKNOWN;
        bool eligible = true;
        string why_not;
    };
}

static int _real_skill(skill_type sk)
{
    return you.skill(sk, 1, true, false);
}

static vector<option_def> _class_options()
{
    vector<option_def> out;

    // Pit brawler: the unarmed fighter of the arena circuit.
    {
        option_def o;
        o.id = "brawler";
        o.name = "Pit Brawler";
        o.summary = "An unarmed fighter the System pays to watch.";
        o.attr[DCE_CON] = 5; o.attr[DCE_STR] = 2;
        o.attr[DCE_INT] = -2; o.attr[DCE_CHA] = -2;
        o.apts = { { SK_UNARMED_COMBAT, 3 }, { SK_FIGHTING, 1 } };
        o.grants = { "Gold for every unarmed kill: 10 x the floor number" };
        o.limits = { "None: weapons, armour and magic all stay usable" };
        o.growth = { "Unarmed Combat aptitude +3, Fighting +1" };
        const int ua = _real_skill(SK_UNARMED_COMBAT);
        if (ua < 5)
        {
            o.eligible = false;
            o.why_not = make_stringf("needs Unarmed Combat 5 trained (you have %d)",
                                     ua);
        }
        out.push_back(o);
    }
    // Sapper: traps and explosives.
    {
        option_def o;
        o.id = "sapper";
        o.name = "Sapper";
        o.summary = "Traps, charges and the machines that hide in walls.";
        o.attr[DCE_DEX] = 1; o.attr[DCE_INT] = 1;
        o.apts = { { SK_EVOCATIONS, 3 }, { SK_ARMOUR, 1 } };
        o.grants = { "Mechanical traps nearby show up on your map",
                     "Armour is 10% more effective",
                     "Dismantle known mechanical traps (walk into them) for "
                     "scrap and trap kits",
                     "Engineering workshop: blast charges at any workbench" };
        o.limits = { "Each trap can be dismantled once" };
        o.growth = { "Evocations aptitude +3 (trap placement and charges), "
                     "Armour +1" };
        const int ev = _real_skill(SK_EVOCATIONS);
        const int kills = you.props[TRAP_KILLS_KEY].get_int();
        if (ev < 5 || kills < 1)
        {
            o.eligible = false;
            o.why_not = make_stringf("needs a deliberate trap kill (%d) and "
                                     "Evocations 5 trained (%d)", kills, ev);
        }
        out.push_back(o);
    }
    // Trader: commerce.
    {
        option_def o;
        o.id = "trader";
        o.name = "Trader";
        o.summary = "Buys low, sells high, and gets out of the way fast.";
        o.attr[DCE_DEX] = 5;
        o.apts = { { SK_DODGING, 3 } };
        o.grants = { "Merchant prices 25% lower",
                     "Sale proceeds 15% higher",
                     "Courier contracts at markets: carry parcels between "
                     "markets for pay" };
        o.limits = { "Sale prices always stay below purchase prices" };
        o.growth = { "Dodging aptitude +3" };
        const int trades = you.props[TRADES_KEY].get_int();
        const int gold = you.props[TRADE_GOLD_KEY].get_int();
        const int market = you.props[MARKET_KEY].get_int();
        if (trades < 3 || gold < 150 || market < 1)
        {
            o.eligible = false;
            o.why_not = make_stringf("needs 3 trades worth 150 gold, one at a "
                                     "market (%d, %d gold, %d)", trades, gold,
                                     market);
        }
        out.push_back(o);
    }

    // The engine's fantasy callings, open to whoever has already been
    // practising what they teach.
    for (int j = 0; j < NUM_JOBS; ++j)
    {
        const job_type job = static_cast<job_type>(j);
        if (job == JOB_SURVIVOR || !is_starting_job(job) || job == JOB_WANDERER)
            continue;
        const job_def &jd = get_job_def(job);
        vector<pair<skill_type, int>> sks;
        for (const auto &e : jd.skills)
            if (e.first != SK_WEAPON && !is_invalid_skill(e.first))
                sks.push_back(e);
        if (sks.empty())
            continue;
        sort(sks.begin(), sks.end(), [](const pair<skill_type, int> &a,
                                        const pair<skill_type, int> &b)
                                     { return a.second > b.second; });
        const skill_type key = sks[0].first;
        // Practised enough in its main skill, and for a magical calling, knows
        // a spell of its kind.
        bool ok = _real_skill(key) >= 3;
        bool magic = false;
        bool knows = false;
        for (spell_type sp : jd.library)
        {
            if (sp == SPELL_NO_SPELL)
                continue;
            magic = true;
            for (spell_type k : you.spells)
                if (k != SPELL_NO_SPELL
                    && (get_spell_disciplines(k) & get_spell_disciplines(sp)))
                {
                    knows = true;
                }
        }
        if (!ok || magic && !knows)
            continue;
        option_def o;
        o.id = string("job:") + get_job_name(job);
        o.name = get_job_name(job);
        o.job = job;
        o.summary = "A dungeon calling built on what you already do.";
        // Its stat profile: +2 to its main stat, +1 to the next.
        vector<pair<int, int>> st = { { jd.s, DCE_STR }, { jd.i, DCE_INT },
                                      { jd.d, DCE_DEX } };
        sort(st.rbegin(), st.rend());
        o.attr[st[0].second] = 2;
        o.attr[st[1].second] = 1;
        string grow;
        for (size_t i = 0; i < sks.size() && i < 3; ++i)
        {
            o.apts.emplace_back(sks[i].first, 2);
            grow += make_stringf("%s%s +2", i ? ", " : "", skill_name(sks[i].first));
        }
        o.growth = { "Aptitudes: " + grow };
        for (spell_type sp : jd.library)
            if (sp != SPELL_NO_SPELL)
                o.library.push_back(sp);
        if (!o.library.empty())
        {
            vector<string> names;
            for (spell_type sp : o.library)
                names.push_back(spell_title(sp));
            o.grants = { "Its spells become learnable (if your mana allows): "
                         + comma_separated_line(names.begin(), names.end(),
                                                ", ", ", ") };
        }
        o.limits = { "None beyond your own body's" };
        out.push_back(o);
    }
    return out;
}

static vector<option_def> _race_options()
{
    vector<option_def> out;
    {
        option_def o;
        o.id = "stay";
        o.name = "Stay human";
        o.summary = "Keep the body you came in with.";
        out.push_back(o);
    }
    const species_def &hu = get_species_def(SP_HUMAN);
    // Rank bodies by how well they suit what this crawler already does.
    vector<skill_type> top;
    for (skill_type sk = SK_FIRST_SKILL; sk < NUM_SKILLS; ++sk)
        if (_real_skill(sk) > 0)
            top.push_back(sk);
    sort(top.begin(), top.end(), [](skill_type a, skill_type b)
         { return you.skill_points[a] > you.skill_points[b]; });
    if (top.size() > 4)
        top.resize(4);
    vector<pair<int, species_type>> ranked;
    for (species_type sp : species::get_all_species())
    {
        if (sp == SP_HUMAN || !species::is_starting_species(sp))
            continue;
        int score = 0;
        for (skill_type sk : top)
            score += species_apt(sk, sp) * 3;
        const species_def &sd = get_species_def(sp);
        score += (sd.s - hu.s) * (you.strength() > you.intel() ? 1 : 0)
               + (sd.i - hu.i) * (you.intel() >= you.strength() ? 1 : 0)
               + (sd.d - hu.d) * (you.dex() > 12 ? 1 : 0);
        ranked.emplace_back(score, sp);
    }
    sort(ranked.rbegin(), ranked.rend());
    for (size_t i = 0; i < ranked.size() && i < 6; ++i)
    {
        const species_type sp = ranked[i].second;
        const species_def &sd = get_species_def(sp);
        option_def o;
        o.id = string("race:") + sd.abbrev;
        o.name = species::name(sp);
        o.summary = "A new body, kept for good.";
        o.attr[DCE_STR] = sd.s - hu.s;
        o.attr[DCE_INT] = sd.i - hu.i;
        o.attr[DCE_DEX] = sd.d - hu.d;
        for (skill_type sk : top)
        {
            const int d = species_apt(sk, sp) - species_apt(sk, SP_HUMAN);
            if (d)
                o.growth.push_back(make_stringf("%s aptitude %+d", skill_name(sk), d));
        }
        if (sd.hp_mod)
            o.grants.push_back(make_stringf("Health %+d0%%", sd.hp_mod));
        if (sd.mp_mod)
            o.grants.push_back(make_stringf("Mana %+d", sd.mp_mod));
        for (const string &f : sd.terse_fake_mutations)
            o.grants.push_back(f);
        for (const auto &m : sd.level_up_mutations)
            if (m.xp_level <= you.experience_level)
                o.grants.push_back(mutation_name(m.mut));
        if (sd.size >= SIZE_LARGE)
            o.limits.push_back("Large: some armour no longer fits");
        if (species::is_undead(sp))
            o.limits.push_back("Undead");
        if (o.limits.empty())
            o.limits.push_back("Equipment that no longer fits falls away");
        o.species = sp;
        out.push_back(o);
    }
    return out;
}

static string _option_text(const option_def &o)
{
    string out = o.summary;
    const string attrs = _attr_line(o.attr);
    if (!attrs.empty())
        out += "\n  Attributes: " + attrs;
    for (const auto &g : o.grants)
        out += "\n  Gains: " + g;
    for (const auto &l : o.limits)
        if (!l.empty())
            out += "\n  Limits: " + l;
    for (const auto &g : o.growth)
        out += "\n  Development: " + g;
    return out;
}

static int _pick_option(const string &title, const vector<option_def> &opts)
{
    Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING | MF_WRAP);
    menu.set_title(new MenuEntry(title, MEL_TITLE));
    int key = 'a';
    vector<int> map;
    for (size_t i = 0; i < opts.size(); ++i)
    {
        const option_def &o = opts[i];
        string text = o.eligible
            ? make_stringf("%s <darkgrey>- %s</darkgrey>", o.name.c_str(),
                           replace_all(_option_text(o), "\n", "; ").c_str())
            : make_stringf("<darkgrey>%s - not yet: %s</darkgrey>", o.name.c_str(),
                           o.why_not.c_str());
        if (o.eligible)
        {
            menu.add_entry(new MenuEntry(text, MEL_ITEM, 1, key++));
            map.push_back(i);
        }
        else
            menu.add_entry(new MenuEntry(text, MEL_SUBTITLE));
    }
    vector<MenuEntry *> sel = menu.show();
    if (sel.empty())
        return -1;
    const int idx = sel[0]->hotkeys[0] - 'a';
    return idx >= 0 && idx < (int)map.size() ? map[idx] : -1;
}

static void _apply_attrs(const option_def &o)
{
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        if (o.attr[a])
            _set_attr(a, o.attr[a]);
}

static void _apply_apts(const option_def &o)
{
    CrawlHashTable &h = you.props[APT_KEY].get_table();
    for (const auto &e : o.apts)
    {
        const string k = skill_name(e.first);
        h[k] = (h.exists(k) ? h[k].get_int() : 0) + e.second;
    }
}

/// The guild registrar (dce-saferoom.cc): race, then class, both permanent.
bool dce_guild_register()
{
    if (you.props.exists(CLASS_KEY))
    {
        mprf("The registrar checks the ledger: you are a %s %s.",
             species::name(you.species).c_str(), you.chr_class_name.c_str());
        return false;
    }
    mpr("The registrar opens a ledger. \"Body first, then trade. Both are "
        "permanent, so read the small print.\"");

    // Race (physiology).
    bool changed = false;
    if (!you.props.exists(RACE_KEY))
    {
        const vector<option_def> races = _race_options();
        const int r = _pick_option("Choose your race (what follows each "
                                   "is exactly what changes)", races);
        if (r < 0)
        {
            canned_msg(MSG_OK);
            return false;
        }
        const option_def &o = races[r];
        if (!yesno(make_stringf("%s:\n%s\nBecome this? It can't be undone.",
                                o.name.c_str(), _option_text(o).c_str()).c_str(),
                   false, 'n'))
        {
            canned_msg(MSG_OK);
            return false;
        }
        if (o.id != "stay")
        {
            const species_type sp = o.species;
            change_species_to(sp);
            for (int a = DCE_STR; a <= DCE_INT; ++a)
                if (a != DCE_CON && o.attr[a])
                    _set_attr(a, o.attr[a]);
        }
        you.props[RACE_KEY] = o.name;
        mprf(MSGCH_INTRINSIC_GAIN, "The ledger records you as %s.",
             o.id == "stay" ? "human, still" : article_a(o.name).c_str());
        changed = true;
    }

    // Class.
    const vector<option_def> classes = _class_options();
    const int c = _pick_option("Choose your class (unavailable ones say what "
                               "they need)", classes);
    if (c < 0)
    {
        canned_msg(MSG_OK);
        if (changed)
            you.turn_is_over = true;
        return changed;
    }
    const option_def &o = classes[c];
    if (!yesno(make_stringf("%s:\n%s\nTake this class? It can't be undone.",
                            o.name.c_str(), _option_text(o).c_str()).c_str(),
               false, 'n'))
    {
        canned_msg(MSG_OK);
        if (changed)
            you.turn_is_over = true;
        return changed;
    }
    _apply_attrs(o);
    _apply_apts(o);
    if (!o.library.empty())
        library_add_spells(o.library);
    if (o.id == "sapper")
    {
        dce_learn_recipe("blast_charge", false);
        dce_learn_recipe("spike_trap", true);
    }
    you.props[CLASS_KEY] = o.id;
    you.chr_class_name = o.name;
    you.redraw_title = true;
    dce_unlock_allocation("guild");
    calc_hp();
    calc_mp();
    mprf(MSGCH_INTRINSIC_GAIN, "You are now a %s %s.",
         species::name(you.species).c_str(), o.name.c_str());
    dsys_award("guild");
    you.turn_is_over = true;
    return true;
}

// ---------------------------------------------------------------------------
// Sapper: seeing and dismantling mechanical traps
// ---------------------------------------------------------------------------

static bool _mechanical(trap_type t)
{
    switch (t)
    {
    case TRAP_NET:
#if TAG_MAJOR_VERSION == 34
    case TRAP_SPEAR:
    case TRAP_BOLT:
#endif
    case TRAP_PLATE:
    case TRAP_ALARM:
        return true;
    default:
        return false;
    }
}

void dce_crawler_turn()
{
    dce_occupation_first_turn();
    if (dce_class() != "sapper")
        return;
    for (radius_iterator ri(you.pos(), 10, C_SQUARE); ri; ++ri)
    {
        trap_def *t = trap_at(*ri);
        if (!t || !_mechanical(t->type) || dce_player_trap(*ri))
            continue;
        if (!env.map_knowledge(*ri).seen()
            || env.map_knowledge(*ri).feat() != t->feature())
        {
            env.map_knowledge(*ri).set_feature(t->feature());
            env.map_knowledge(*ri).flags |= MAP_SEEN_FLAG;
            if (!you.props.exists("dce_trap_sense_told"))
            {
                you.props["dce_trap_sense_told"] = true;
                mpr("You sense the workings of a trap nearby.");
            }
        }
    }
}

bool dce_try_dismantle(const coord_def &p)
{
    if (dce_class() != "sapper")
        return false;
    trap_def *t = trap_at(p);
    if (!t || !_mechanical(t->type) || dce_player_trap(p))
        return false;
    if (!yesno(make_stringf("Dismantle the %s?", t->name(DESC_PLAIN).c_str()).c_str(),
               true, 'y'))
    {
        return false;
    }
    const string name = t->name(DESC_THE);
    t->destroy();
    dce_add_material("scrap", 2);
    mprf("You take %s apart and pocket the parts (2 pieces of scrap).",
         name.c_str());
    if (coinflip())
    {
        {
            item_def kit = dce_make_trap_kit(1);
            if (!dce_merge_into_pack(kit, false) && !move_item_to_inv(kit, true))
                copy_item_to_grid(kit, you.pos());
        }
        mpr("Its trigger still works: you have a spike trap kit.");
    }
    you.turn_is_over = true;
    you.time_taken = 2 * BASELINE_DELAY;
    return true;
}

// ---------------------------------------------------------------------------
// Merchants: selling, and a trader's courier contracts
// ---------------------------------------------------------------------------

#define CONTRACT_KEY    "dce_contract"       // district key of the destination
#define CONTRACT_PAY    "dce_contract_pay"
#define CONTRACT_FLOOR  "dce_contract_floor"

/// What a merchant pays for an item: under a third of its value (Charisma
/// and a trader's knack raise that), and never more than half of what was
/// paid for it, so buying to resell never pays.
/// A merchant's negotiated discount (and sale bonus), percent; 0 if none.
int dce_haggle_percent(const coord_def &shop_pos)
{
    const string k = make_stringf("%d,%d", shop_pos.x, shop_pos.y);
    return env.properties.exists("dce_haggle")
           && env.properties["dce_haggle"].get_table().exists(k)
           ? env.properties["dce_haggle"].get_table()[k].get_int() : 0;
}

int dce_sale_price(const item_def &item)
{
    const int value = item_value(item, item.is_identified());
    int price = value * 30 / 100 * dce_price_percent(false) / 100;
    if (const shop_struct *sh = shop_at(you.pos()))
        price = price * (100 + dce_haggle_percent(sh->pos)) / 100;
    if (item.props.exists("dce_paid"))
        price = min(price, item.props["dce_paid"].get_int() / 2);
    return max(0, price);
}

static bool _sellable(const item_def &item)
{
    return item.defined() && item.base_type != OBJ_GOLD
           && !item_is_equipped(item) && dsys_cannot_drop_reason(item).empty()
           && item.base_type != OBJ_RUNES && item.base_type != OBJ_ORBS
           && dce_sale_price(item) > 0;
}

static bool _sell_items(shop_struct &shop)
{
    Menu menu(MF_MULTISELECT | MF_ALLOW_FORMATTING);
    menu.set_title(new MenuEntry(make_stringf("Sell to %s (you have %d gold)",
                                              shop_name(shop).c_str(), you.gold),
                                 MEL_TITLE));
    vector<int> slots;
    for (int i = 0; i < ENDOFPACK; ++i)
    {
        const item_def &it = you.inv[i];
        if (!_sellable(it))
            continue;
        menu.add_entry(new MenuEntry(make_stringf("%s <yellow>(%d gold)</yellow>",
                                                  it.name(DESC_A).c_str(),
                                                  dce_sale_price(it)),
                                     MEL_ITEM, 1, index_to_letter(it.link)));
        slots.push_back(i);
    }
    if (slots.empty())
    {
        mpr("You have nothing this merchant wants.");
        return false;
    }
    vector<MenuEntry *> sel = menu.show();
    int total = 0;
    int count = 0;
    for (MenuEntry *e : sel)
    {
        const int letter = e->hotkeys[0];
        for (int i : slots)
        {
            item_def &it = you.inv[i];
            if (!it.defined() || index_to_letter(it.link) != letter)
                continue;
            const int price = dce_sale_price(it);
            item_def copy = it;
            copy.props.erase("dce_paid");
            if (shop.stock.size() < 20)
                shop.stock.push_back(copy);
            dec_inv_item_quantity(i, it.quantity);
            total += price;
            ++count;
        }
    }
    if (!count)
        return false;
    you.add_gold(total);
    dce_note_trade(total, dce_safe_room_at(you.pos()));
    mprf("You sell %d item%s for %d gold.", count, count == 1 ? "" : "s", total);
    you.turn_is_over = true;
    return true;
}

static bool _contract_here()
{
    if (!you.props.exists(CONTRACT_KEY))
        return false;
    const int m = dce_world_map(level_id::current());
    if (m < 0 || dce_map_district_key(m) != you.props[CONTRACT_KEY].get_string())
        return false;
    const int pay = you.props[CONTRACT_PAY].get_int();
    you.props.erase(CONTRACT_KEY);
    you.props.erase(CONTRACT_PAY);
    you.props.erase(CONTRACT_FLOOR);
    you.add_gold(pay);
    dce_note_trade(pay, true);
    mprf(MSGCH_GOD, "<cyan>You hand over the sealed parcel. The merchant counts "
         "out %d gold.</cyan>", pay);
    dsys_award("contract");
    return true;
}

static bool _offer_contract()
{
    if (you.props.exists(CONTRACT_KEY))
    {
        mprf("You already carry a parcel for %s.",
             you.props["dce_contract_name"].get_string().c_str());
        return false;
    }
    const int here = dce_world_map(level_id::current());
    if (here < 0)
    {
        mpr("This merchant has no contracts for outsiders.");
        return false;
    }
    const int floor = dce_map_floor(here);
    vector<int> dest;
    for (int m = 0; m < dce_world_map_count(); ++m)
    {
        if (dce_map_floor(m) == floor
            && dce_map_district_key(m) != dce_map_district_key(here)
            && !(dce_map_flags(m) & WMAP_OPTIONAL))
        {
            dest.push_back(m);
        }
    }
    if (dest.empty())
    {
        mpr("There's nowhere on this floor to deliver to.");
        return false;
    }
    const int m = dest[random2(dest.size())];
    const string name = dce_district_display_name(dce_map_district(m));
    const int pay = 40 * floor + 20 * random2(4);
    if (!yesno(make_stringf("Courier contract: carry a sealed parcel to any "
                            "merchant in %s for %d gold. Accept?", name.c_str(),
                            pay).c_str(), true, 'y'))
    {
        return false;
    }
    you.props[CONTRACT_KEY] = dce_map_district_key(m);
    you.props[CONTRACT_PAY] = pay;
    you.props[CONTRACT_FLOOR] = floor;
    you.props["dce_contract_name"] = name;
    mprf("You take the parcel. Deliver it to a merchant in %s.", name.c_str());
    return true;
}

/// The counter of a shop: buy (return 0 to open the shop's own menu), sell,
/// or contracts. Nonzero when the visit is over.
int dce_shop_counter(shop_struct &shop)
{
    if (_contract_here())
        more();
    vector<string> acts;
    Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
    menu.set_title(new MenuEntry(shop_name(shop), MEL_TITLE));
    int key = 'a';
    menu.add_entry(new MenuEntry("Buy", MEL_ITEM, 1, key++));
    acts.push_back("buy");
    menu.add_entry(new MenuEntry("Sell", MEL_ITEM, 1, key++));
    acts.push_back("sell");
    if (dce_use_based_skills() && !dce_haggle_percent(shop.pos))
    {
        const string ctx = make_stringf("haggle:%d,%d", shop.pos.x, shop.pos.y);
        const int chance = dce_check_chance("negotiation", DIFF_STANDARD, -5, DCE_CHA);
        menu.add_entry(new MenuEntry(make_stringf(
            "Haggle for better prices <darkgrey>[Negotiation, %s; one action; "
            "%d%% off buying and on top of selling if it works]</darkgrey>%s",
            dce_likelihood(chance), min(20, 5 + dce_pskill("negotiation")),
            dce_check_blocked(ctx, "negotiation", -5, DCE_CHA)
                ? " <red>(already refused)</red>" : ""), MEL_ITEM, 1, key++));
        acts.push_back("haggle");
    }
    if (dce_class() == "trader" || dce_use_based_skills())
    {
        menu.add_entry(new MenuEntry("Courier contracts", MEL_ITEM, 1, key++));
        acts.push_back("contract");
    }
    vector<MenuEntry *> sel = menu.show();
    if (sel.empty())
        return 1;
    const int idx = sel[0]->hotkeys[0] - 'a';
    if (idx < 0 || idx >= (int)acts.size() || acts[idx] == "buy")
        return 0;
    if (acts[idx] == "haggle")
    {
        const string ctx = make_stringf("haggle:%d,%d", shop.pos.x, shop.pos.y);
        if (dce_check_blocked(ctx, "negotiation", -5, DCE_CHA))
        {
            mpr("The merchant already said no, and nothing has changed.");
            return 0;
        }
        you.turn_is_over = true;
        if (dce_check("negotiation", DIFF_STANDARD, -5, ctx, true, DCE_CHA))
        {
            const int pct = min(20, 5 + dce_pskill("negotiation"));
            env.properties["dce_haggle"].get_table()[
                make_stringf("%d,%d", shop.pos.x, shop.pos.y)] = pct;
            mprf("The merchant sighs. \"Fine. %d%% for you, and don't tell "
                 "anyone.\"", pct);
        }
        else
        {
            mpr("The merchant folds their arms. \"Prices are prices.\"");
            // Counteroffer (Negotiation 5): one revised offer, sweetened with
            // real goods. Not a free reroll: it costs, and it's once.
            const string cctx = ctx + ":counter";
            if (dce_pskill_rank("negotiation") >= 5 && you.gold >= 15
                && !you.props["dce_counteroffers"].get_table().exists(cctx)
                && yesno(make_stringf("Counteroffer: put 15 gold on the table "
                         "up front for the same deal? (Negotiation, %s)",
                         dce_likelihood(dce_check_chance("negotiation",
                             DIFF_STANDARD, 15, DCE_CHA))).c_str(), true, 'n'))
            {
                you.props["dce_counteroffers"].get_table()[cctx] = true;
                you.del_gold(15);
                if (dce_check("negotiation", DIFF_STANDARD, 15, cctx, true, DCE_CHA))
                {
                    const int pct = min(20, 5 + dce_pskill("negotiation"));
                    env.properties["dce_haggle"].get_table()[
                        make_stringf("%d,%d", shop.pos.x, shop.pos.y)] = pct;
                    mprf("The merchant pockets the gold. \"%d%% it is.\"", pct);
                }
                else
                    mpr("The merchant pockets the gold anyway. \"Thanks.\"");
            }
        }
        return 0;
    }
    if (acts[idx] == "sell")
        _sell_items(shop);
    else
        _offer_contract();
    return 1;
}

vector<pair<string, string>> dce_contract_lines()
{
    vector<pair<string, string>> out;
    if (you.props.exists(CONTRACT_KEY))
    {
        out.emplace_back("Courier contract", make_stringf("parcel for %s, %d gold",
            you.props["dce_contract_name"].get_string().c_str(),
            you.props[CONTRACT_PAY].get_int()));
    }
    return out;
}
