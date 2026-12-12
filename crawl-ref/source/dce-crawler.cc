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
#include "player-stats.h"
#include "prompt.h"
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

bool dce_attributes_active()
{
    return you.props.exists(ATTR_ON_KEY);
}

int dce_con()
{
    return you.props.exists(CON_KEY) ? you.props[CON_KEY].get_int() : 10;
}

int dce_cha()
{
    return you.props.exists(CHA_KEY) ? you.props[CHA_KEY].get_int() : 10;
}

static void _set_attr(int attr, int delta)
{
    switch (attr)
    {
    case DCE_STR: modify_stat(STAT_STR, delta, true); break;
    case DCE_INT: modify_stat(STAT_INT, delta, true); break;
    case DCE_DEX: modify_stat(STAT_DEX, delta, true); break;
    case DCE_CON:
        you.props[CON_KEY] = max(1, dce_con() + delta);
        calc_hp();
        break;
    case DCE_CHA:
        you.props[CHA_KEY] = max(1, dce_cha() + delta);
        break;
    }
    you.redraw_stats.init(true);
}

static int _attr_value(int attr)
{
    switch (attr)
    {
    case DCE_STR: return you.base_stats[STAT_STR];
    case DCE_INT: return you.base_stats[STAT_INT];
    case DCE_DEX: return you.base_stats[STAT_DEX];
    case DCE_CON: return dce_con();
    default:      return dce_cha();
    }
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

int dce_regen_percent()
{
    if (!dce_attributes_active())
        return 100;
    return max(50, 100 + 5 * (dce_con() - 10));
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
    return 33 + max(-10, min(20, 2 * (dce_cha() - 10)));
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
        int attr[NUM_DCE_ATTRS];
        vector<pair<skill_type, int>> skills;
        vector<pair<const char *, int>> practical;
        int free_points;          // attribute points to place at creation
    };
}

// What an ordinary person brings: a working life's practical knowledge, not
// a dungeon class. Attribute order: Str, Dex, Con, Int, Cha.
static const vector<occupation_def> occupations =
{
    { "warehouse", "Warehouse worker",
      "Years of lifting, stacking and fixing pallet jacks. A box cutter in "
      "your pocket and gloves on your hands.",
      { 2, 0, 1, 0, 0 }, { { SK_FIGHTING, 1 }, { SK_ARMOUR, 1 } },
      { { "salvage", 2 }, { "engineering", 1 }, { "athletics", 1 } }, 3 },
    { "cook", "Line cook",
      "Twelve-hour shifts on the line. You can butcher, cook for forty and "
      "treat a burn.",
      { 0, 1, 1, 1, 0 }, { },
      { { "cooking", 3 }, { "salvage", 1 }, { "medicine", 1 } }, 3 },
    { "paramedic", "Paramedic",
      "Calm under pressure, good with frightened people. Your kit came with "
      "you.",
      { 0, 0, 1, 1, 1 }, { },
      { { "medicine", 3 }, { "conversation", 1 } }, 3 },
    { "electrician", "Electrician",
      "Wiring, panels and machinery. You know what a live wire does to "
      "whatever touches it.",
      { 0, 1, 0, 2, 0 }, { },
      { { "electronics", 3 }, { "engineering", 1 }, { "salvage", 1 } }, 3 },
    { "courier", "Bike courier",
      "Quick, wiry, used to dodging traffic and talking your way past "
      "doormen.",
      { 0, 2, 1, 0, 0 }, { { SK_DODGING, 2 }, { SK_STEALTH, 1 } },
      { { "athletics", 2 }, { "deception", 1 } }, 3 },
    { "instructor", "Martial-arts instructor",
      "You taught kickboxing at a strip-mall gym, and you can make a "
      "teenager do push-ups with a look.",
      { 1, 1, 1, 0, 0 }, { { SK_UNARMED_COMBAT, 3 }, { SK_FIGHTING, 1 } },
      { { "intimidation", 1 } }, 3 },
    { "guard", "Night-shift security guard",
      "A baton, a stab vest and a lot of practice looking like trouble.",
      { 1, 0, 1, 0, 1 }, { { SK_MACES_FLAILS, 2 }, { SK_ARMOUR, 1 } },
      { { "intimidation", 2 } }, 3 },
    { "pitcher", "Softball pitcher",
      "Weekend league ace. You can put things where you want them.",
      { 1, 2, 0, 0, 0 }, { { SK_THROWING, 3 } },
      { }, 3 },
    { "teacher", "Schoolteacher",
      "Twenty-eight teenagers at once: you can explain anything, spot a "
      "lie and talk a fight down.",
      { 0, 0, 0, 2, 2 }, { },
      { { "conversation", 2 }, { "performance", 1 }, { "deception", 1 } }, 3 },
    { "vetnurse", "Veterinary nurse",
      "Animals trust you; you know how to calm them, treat them and what "
      "they like to eat.",
      { 0, 0, 1, 0, 2 }, { },
      { { "animal_handling", 3 }, { "medicine", 1 }, { "cooking", 1 } }, 3 },
    { "civilian", "Ordinary civilian",
      "Nothing that would look good on a dungeon CV. You'll make yourself "
      "up as you go.",
      { 0, 0, 0, 0, 0 }, { }, { }, 6 },
};

static string _pending_occupation;

static const occupation_def *_occupation(const string &id)
{
    for (const auto &o : occupations)
        if (id == o.id)
            return &o;
    return nullptr;
}

static string _attr_line(const int *attr)
{
    vector<string> parts;
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        if (attr[a])
            parts.push_back(make_stringf("%s %+d", _attr_abbr(a), attr[a]));
    return comma_separated_line(parts.begin(), parts.end(), ", ", ", ");
}

static int _pending_alloc[NUM_DCE_ATTRS];
static bool _pending_random = false;

static string _occupation_skills(const occupation_def &o)
{
    vector<string> sk;
    for (const auto &p : o.practical)
        sk.push_back(make_stringf("%s %d", dce_pskill_name(p.first).c_str(), p.second));
    for (const auto &n : o.skills)
        sk.push_back(make_stringf("%s %d", skill_name(n.first), n.second));
    return sk.empty() ? "no special skills"
                      : comma_separated_line(sk.begin(), sk.end(), ", ", ", ");
}

// Starting attributes: 50 points across the five, each between these bounds
// (provisional until the character specification's numbers arrive).
static const int START_TOTAL = 50, START_MIN = 6, START_MAX = 16;

/// The split an occupation suggests: 10 each plus its working life, with the
/// excess taken from the attributes it gives nothing to.
static void _default_split(const occupation_def &o, int v[NUM_DCE_ATTRS])
{
    int sum = 0;
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        sum += v[a] = 10 + o.attr[a];
    static const int order[] = { DCE_CHA, DCE_INT, DCE_DEX, DCE_STR, DCE_CON };
    for (int i = 0; sum > START_TOTAL && i < 50; ++i)
    {
        const int a = order[i % NUM_DCE_ATTRS];
        if (o.attr[a] <= 0 && v[a] > START_MIN)
            --v[a], --sum;
    }
    for (int i = 0; sum < START_TOTAL && i < 50; ++i)
    {
        const int a = order[NUM_DCE_ATTRS - 1 - i % NUM_DCE_ATTRS];
        if (v[a] < START_MAX)
            ++v[a], ++sum;
    }
}

/// Distributing the 50 starting points, from the occupation's suggestion.
/// false if cancelled.
static bool _choose_starting_attributes(const occupation_def &o)
{
    _default_split(o, _pending_alloc);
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
            "  <darkgrey>%d points across five attributes, each %d-%d. "
            "Your working life suggests this split.</darkgrey>",
            START_TOTAL, START_MIN, START_MAX), MEL_SUBTITLE));
        for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        {
            static const char *what[] =
            {
                "melee and thrown damage, carrying heavy gear",
                "accuracy, evasion, firing and throwing speed",
                "health, natural recovery, poison resistance",
                "mana (one point each), spell power",
                "prices, persuasion, animals, how many companions",
            };
            MenuEntry *me = new MenuEntry(make_stringf(
                "%-12s %2d <darkgrey>- %s</darkgrey>", _attr_name(a),
                _pending_alloc[a], what[a]), MEL_ITEM, 1, 'a' + a);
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
                || keyin == CK_ENTER || keyin == '\n' || keyin == 'z')
            {
                if (keyin != 'z' && keyin >= 'A' + NUM_DCE_ATTRS)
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

/// A random split around an occupation's suggestion.
static void _random_split(const occupation_def &o)
{
    _default_split(o, _pending_alloc);
    for (int i = 0; i < 4; ++i)
    {
        const int from = random2(NUM_DCE_ATTRS), to = random2(NUM_DCE_ATTRS);
        if (from != to && _pending_alloc[from] > START_MIN
            && _pending_alloc[to] < START_MAX)
        {
            --_pending_alloc[from], ++_pending_alloc[to];
        }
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
                "      <lightgrey>%s%s%s</lightgrey>",
                _attr_line(o.attr).c_str(), _attr_line(o.attr).empty() ? "" : "; ",
                _occupation_skills(o).c_str()), MEL_SUBTITLE));
        }
        menu.add_entry(new MenuEntry("Somebody else (random)", MEL_ITEM, 1, '*'));
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
        {
            if (crawl_state.seen_hups)
                return false;
            continue;
        }
        const int k = sel[0]->hotkeys[0];
        if (k == '*')
        {
            const occupation_def &o = occupations[random2(occupations.size())];
            _pending_occupation = o.id;
            _pending_random = true;
            _random_split(o);
            return true;
        }
        const occupation_def &o = occupations[k - 'a'];
        if (_choose_starting_attributes(o))
        {
            _pending_occupation = o.id;
            _pending_random = false;
            return true;
        }
    }
}

/// Character setup for a survivor (ng-setup.cc, give_items_skills).
void dce_apply_occupation()
{
    if (_pending_occupation.empty())
    {
        // No menu (e.g. a scripted start): a random life, randomly placed.
        const occupation_def &r = occupations[random2(occupations.size())];
        _pending_occupation = r.id;
        _random_split(r);
    }
    const occupation_def *o = _occupation(_pending_occupation);
    _pending_occupation.clear();
    ASSERT(o);

    you.props[ATTR_ON_KEY] = true;
    you.props[OCC_KEY] = o->id;
    // Everyone starts at 10, plus their working life, plus the points they
    // placed themselves.
    int v[NUM_DCE_ATTRS];
    for (int a = 0; a < NUM_DCE_ATTRS; ++a)
        v[a] = _pending_alloc[a];
    you.props[CON_KEY] = v[DCE_CON];
    you.props[CHA_KEY] = v[DCE_CHA];
    you.base_stats[STAT_STR] = v[DCE_STR];
    you.base_stats[STAT_INT] = v[DCE_INT];
    you.base_stats[STAT_DEX] = v[DCE_DEX];
    you.props[POINTS_KEY] = 0;

    // Prior experience: practical skills and any combat-adjacent ones. The
    // survivor's job grants nothing else; dungeon skills are learned here.
    for (int sk = SK_FIRST_SKILL; sk < NUM_SKILLS; ++sk)
        you.skills[sk] = 0;
    for (const auto &s : o->skills)
        you.skills[s.first] = s.second;
    for (const auto &p : o->practical)
        dce_pskill_set(p.first, p.second * 10);
    // Whatever they were wearing when they were taken.
    for (item_def &item : you.inv)
        if (item.defined() && item.is_type(OBJ_ARMOUR, ARM_ROBE))
            item.props["dce_name"] = "everyday clothes";

    const string id = o->id;
    item_def *it = nullptr;
    if (id == "warehouse")
    {
        if ((it = newgame_make_item(OBJ_WEAPONS, WPN_DAGGER)))
            it->props["dce_name"] = "box cutter";
        newgame_make_item(OBJ_ARMOUR, ARM_GLOVES);
    }
    else if (id == "cook")
    {
        // A kitchen knife, not training in knife-fighting.
        if ((it = newgame_make_item(OBJ_WEAPONS, WPN_DAGGER)))
            it->props["dce_name"] = "chef's knife";
        you.props["dce_occ_materials"] = "meat:2,dressing:1";
    }
    else if (id == "paramedic")
    {
        newgame_make_item(OBJ_POTIONS, POT_CURING, 1);
        you.props["dce_occ_materials"] = "dressing:6";
    }
    else if (id == "electrician")
    {
        newgame_make_item(OBJ_ARMOUR, ARM_GLOVES);
        if ((it = newgame_make_item(OBJ_WEAPONS, WPN_CLUB)))
            it->props["dce_name"] = "heavy wrench";
        you.props["dce_occ_trapkit"] = true;
        you.props["dce_occ_materials"] = "scrap:3";
    }
    else if (id == "courier")
        newgame_make_item(OBJ_ARMOUR, ARM_HELMET);
    else if (id == "guard")
    {
        if ((it = newgame_make_item(OBJ_WEAPONS, WPN_CLUB)))
            it->props["dce_name"] = "baton";
        newgame_make_item(OBJ_ARMOUR, ARM_LEATHER_ARMOUR);
    }
    else if (id == "pitcher")
        newgame_make_item(OBJ_MISSILES, MI_BOOMERANG, 4);
    else if (id == "teacher")
        you.props["dce_occ_materials"] = "dressing:1";
    else if (id == "vetnurse")
    {
        you.props["dce_occ_treats"] = true;
        you.props["dce_occ_materials"] = "dressing:2";
    }

    you.chr_class_name = o->name;
}

/// Items that need the full game state (first turn).
void dce_occupation_first_turn()
{
    if (you.props.exists("dce_occ_trapkit"))
    {
        you.props.erase("dce_occ_trapkit");
        dce_merge_into_pack(dce_make_trap_kit(2), true);
    }
    if (you.props.exists("dce_occ_treats"))
    {
        you.props.erase("dce_occ_treats");
        dce_merge_into_pack(dce_make_treat(3), true);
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
        dce_merge_into_pack(dce_make_trap_kit(1), false);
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
int dce_sale_price(const item_def &item)
{
    const int value = item_value(item, item.is_identified());
    int price = value * 30 / 100 * dce_price_percent(false) / 100;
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
    if (dce_class() == "trader")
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
