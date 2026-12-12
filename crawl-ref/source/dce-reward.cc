/**
 * @file
 * @brief Reward boxes: a quality grade (Bronze to Celestial) and a category
 *        (Adventurer, Weapon, Boss, ...), contents generated in full when the
 *        box is awarded and stored on the box. Opening (safe rooms only)
 *        delivers everything: items, gold, skill advancement, learned spells,
 *        recipes, materials and equipment enhancements. Items that don't fit
 *        stay in the opened box until collected. Boxes can't be dropped, and
 *        unopened boxes are lost with the crawler.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "acquire.h"
#include "artefact.h"
#include "describe.h"
#include "english.h"
#include "env.h"
#include "invent.h"
#include "mapdef.h"
#include "item-name.h"
#include "item-prop.h"
#include "item-status-flag-type.h"
#include "items.h"
#include "makeitem.h"
#include "message.h"
#include "mutation.h"
#include "notes.h"
#include "player.h"
#include "player-equip.h"
#include "prompt.h"
#include "random.h"
#include "skills.h"
#include "spl-book.h"
#include "spl-util.h"
#include "state.h"
#include "stringutil.h"

#define BOX_ITEMS_KEY   "box_items"     // vector of SV_HASH entries
#define BOX_REASON_KEY  "box_reason"
#define BOX_CAT_KEY     "box_cat"
#define BOX_OPENED_KEY  "box_opened"
#define BOX_QUEUE_KEY   "dce_box_queue" // boxes held by the System (pack full)
#define FROM_BOX_KEY    "dce_from_box"

static const char *grade_names[] =
{
    "Bronze", "Silver", "Gold", "Platinum", "Legendary", "Celestial",
};

const char *dsys_box_tier_name(int grade)
{
    return grade_names[max(0, min((int)NUM_BOX_GRADES - 1, grade))];
}

static string _category(const item_def &box)
{
    return box.props.exists(BOX_CAT_KEY) ? box.props[BOX_CAT_KEY].get_string()
                                         : string("Adventurer");
}

static bool _opened(const item_def &box)
{
    return box.props.exists(BOX_OPENED_KEY);
}

string dsys_box_name(const item_def &box)
{
    string name = make_stringf("%s %s Box", dsys_box_tier_name(box.plus),
                               _category(box).c_str());
    if (_opened(box))
    {
        const int n = box.props.exists(BOX_ITEMS_KEY)
                      ? box.props[BOX_ITEMS_KEY].get_vector().size() : 0;
        name = make_stringf("opened %s (%d waiting)", name.c_str(), n);
    }
    return name;
}

bool dsys_box_is_bound(const item_def &item)
{
    return item.is_type(OBJ_MISCELLANY, MISC_REWARD_BOX);
}

string dsys_cannot_drop_reason(const item_def &item)
{
    if (!dsys_box_is_bound(item))
        return "";
    return _opened(item)
        ? "Collect what's left in the box first; it stays with you until then."
        : "Reward boxes are bound to you. They can't be dropped, only opened "
          "in a safe room.";
}

bool dsys_item_from_box(const item_def &item)
{
    return item.props.exists(FROM_BOX_KEY);
}

// ---------------------------------------------------------------------------
// Content generation
// ---------------------------------------------------------------------------

static bool _bad_artefact(const item_def &it)
{
    if (!is_artefact(it))
        return false;
    artefact_properties_t props;
    artefact_properties(it, props);
    for (int i = 0; i < ART_PROPERTIES; ++i)
    {
        const artefact_prop_type p = static_cast<artefact_prop_type>(i);
        if (p == ARTP_BRAND || p == ARTP_BASE_DELAY || p == ARTP_BASE_ACC
            || p == ARTP_BASE_DAM)
        {
            continue;
        }
        if (!props[i])
            continue;
        if (props[i] < 0 || !artp_potentially_good(p))
            return true;
    }
    return false;
}

/// Box equipment is never cursed: no negative enchantments or bad properties.
static void _sanitise(item_def &it)
{
    if ((it.base_type == OBJ_WEAPONS || it.base_type == OBJ_ARMOUR)
        && it.plus < 0)
    {
        it.plus = 0;
    }
    if (it.base_type == OBJ_JEWELLERY && it.plus < 0)
        it.plus = -it.plus;
    it.flags |= ISFLAG_IDENTIFIED;
    it.props[FROM_BOX_KEY] = true;
}

static item_def _rolled(object_class_type cls, int sub, int level, int qty = 0)
{
    item_def copy;
    for (int tries = 0; tries < 10; ++tries)
    {
        const int idx = items(false, cls, sub, level);
        if (idx == NON_ITEM)
            return copy;
        copy = env.item[idx];
        // A named artefact must stay marked as existing while in the box.
        destroy_item(idx, !is_unrandom_artefact(copy));
        if (!_bad_artefact(copy))
            break;
        if (is_unrandom_artefact(copy))
            set_unique_item_status(copy, UNIQ_NOT_EXISTS);
        copy.clear();
    }
    if (!copy.defined())
        return copy;
    if (qty > 0)
        copy.quantity = qty;
    copy.pos.reset();
    copy.link = NON_ITEM;
    _sanitise(copy);
    return copy;
}

static item_def _acquired(object_class_type cls)
{
    item_def it;
    for (int tries = 0; tries < 10; ++tries)
    {
        it = acquirement_item_def(cls);
        if (!_bad_artefact(it))
            break;
        if (is_unrandom_artefact(it))
            set_unique_item_status(it, UNIQ_NOT_EXISTS);
        it.clear();
    }
    if (!it.defined())
        return it;
    it.pos.reset();
    it.link = NON_ITEM;
    _sanitise(it);
    return it;
}

static void _add_item(CrawlVector &v, item_def it)
{
    if (!it.defined())
        return;
    CrawlHashTable e;
    e["kind"] = string("item");
    e["item"] = it;
    v.push_back(e);
}

static void _add(CrawlVector &v, const string &kind, const string &what, int n)
{
    CrawlHashTable e;
    e["kind"] = kind;
    e["what"] = what;
    e["n"] = n;
    v.push_back(e);
}

static int _floor()
{
    return max(1, dce_floor_here());
}

static int _item_level(int grade)
{
    return grade == BOX_BRONZE ? env.absdepth0 + 2 : ISPEC_GOOD_ITEM;
}

static skill_type _best_of(const vector<skill_type> &sks)
{
    skill_type best = sks[0];
    for (skill_type sk : sks)
        if (you.skill_points[sk] > you.skill_points[best])
            best = sk;
    return best;
}

static skill_type _best_melee_skill()
{
    return _best_of({ SK_UNARMED_COMBAT, SK_SHORT_BLADES, SK_LONG_BLADES,
                      SK_AXES, SK_MACES_FLAILS, SK_POLEARMS, SK_STAVES });
}

/// The skills the crawler has actually been using, best first.
static vector<skill_type> _trained_skills()
{
    vector<skill_type> out;
    for (skill_type sk = SK_FIRST_SKILL; sk < NUM_SKILLS; ++sk)
        if (!is_invalid_skill(sk) && !is_useless_skill(sk)
            && you.skill_points[sk] > 0 && you.skills[sk] < MAX_SKILL_LEVEL)
        {
            out.push_back(sk);
        }
    sort(out.begin(), out.end(), [](skill_type a, skill_type b)
         { return you.skill_points[a] > you.skill_points[b]; });
    if (out.empty())
        out.push_back(SK_FIGHTING);
    return out;
}

static item_def _melee_weapon(int grade, skill_type sk)
{
    for (int t = 0; t < 30; ++t)
    {
        item_def w = grade >= BOX_GOLD ? _acquired(OBJ_WEAPONS)
                                       : _rolled(OBJ_WEAPONS, OBJ_RANDOM,
                                                 _item_level(grade));
        if (!w.defined() || is_range_weapon(w))
            continue;
        if (sk == SK_UNARMED_COMBAT || item_attack_skill(w) == sk || t > 20)
        {
            if (grade >= BOX_PLATINUM && !is_artefact(w) && t < 25)
                continue;
            return w;
        }
    }
    return item_def();
}

/// "+3 Unarmed Combat while worn": a ring that makes fists better.
static item_def _brawler_ring(int amount)
{
    item_def r = _rolled(OBJ_JEWELLERY, RING_SLAYING, ISPEC_GOOD_ITEM);
    if (!r.defined())
        return r;
    r.sub_type = RING_PROTECTION; // the ring itself also guards a little
    r.plus = 1;
    dce_set_item_skill_bonus(r, SK_UNARMED_COMBAT, amount);
    r.props["dce_name"] = make_stringf("ring of the Brawler (%+d Unarmed Combat)",
                                       amount);
    return r;
}

static spell_type _box_spell(int grade);

/// A ring that lends its wearer a spell: castable only while worn, unless
/// the crawler learns the spell properly.
static item_def _spell_ring(int grade)
{
    item_def r = _rolled(OBJ_JEWELLERY, RING_MAGICAL_POWER, ISPEC_GOOD_ITEM);
    if (!r.defined())
        return r;
    const spell_type sp = _box_spell(grade);
    dce_set_item_granted_spell(r, sp);
    r.props["dce_name"] = make_stringf("ring of %s", spell_title(sp));
    return r;
}

static item_def _ranged_weapon(int grade)
{
    // Guns for crawlers who have been shooting or who have nothing better.
    const bool thrower = you.skill_points[SK_THROWING]
                         > you.skill_points[SK_RANGED_WEAPONS];
    if (thrower && grade < BOX_GOLD)
    {
        return _rolled(OBJ_MISSILES, coinflip() ? MI_JAVELIN : MI_BOOMERANG,
                       _item_level(grade), 6 + 2 * grade);
    }
    if (grade >= BOX_GOLD)
    {
        for (int t = 0; t < 20; ++t)
        {
            item_def w = _acquired(OBJ_WEAPONS);
            if (w.defined() && is_range_weapon(w))
                return w;
        }
    }
    const weapon_type wt = random_choose_weighted(
        6, WPN_PISTOL, 4, WPN_SHOTGUN, grade >= BOX_SILVER ? 3 : 0, WPN_AUTO_RIFLE,
        grade >= BOX_GOLD ? 2 : 0, WPN_PLASMA_RIFLE, 3, WPN_SHORTBOW,
        2, WPN_SLING);
    return _rolled(OBJ_WEAPONS, wt, _item_level(grade));
}

static item_def _apparel(int grade)
{
    if (grade >= BOX_GOLD)
        return _acquired(OBJ_ARMOUR);
    // Something for an empty slot if there is one.
    static const armour_type pieces[] =
    {
        ARM_LEATHER_ARMOUR, ARM_HELMET, ARM_BOOTS, ARM_GLOVES, ARM_CLOAK,
        ARM_BUCKLER,
    };
    for (int t = 0; t < 12; ++t)
    {
        const armour_type at = RANDOM_ELEMENT(pieces);
        item_def a = _rolled(OBJ_ARMOUR, at, _item_level(grade));
        if (!a.defined() || !can_equip_item(a))
            continue;
        if (you.equipment.get_first_slot_item(get_armour_slot(a)) && t < 8)
            continue;
        return a;
    }
    return item_def();
}

// Spells already placed in the box being rolled, so one box never holds the
// same spell twice (a tome and a ring of the same spell would be a dud).
static set<spell_type> _box_taken_spells;

static spell_type _box_spell(int grade)
{
    // Spells the crawler can actually use soon: low level, any school.
    const int maxlvl = min(9, 2 + grade);
    vector<spell_type> pool;
    for (int s = SPELL_NO_SPELL + 1; s < NUM_SPELLS; ++s)
    {
        const spell_type sp = static_cast<spell_type>(s);
        if (!is_valid_spell(sp) || !is_player_book_spell(sp)
            || spell_difficulty(sp) > maxlvl || spell_is_useless(sp, false, true)
            || you.has_spell(sp) || you.spell_library[sp]
            || _box_taken_spells.count(sp))
        {
            continue;
        }
        pool.push_back(sp);
    }
    if (pool.empty())
        return SPELL_MAGIC_DART;
    const spell_type pick = pool[random2(pool.size())];
    _box_taken_spells.insert(pick);
    return pick;
}

static void _skill_potions(CrawlVector &v, int n)
{
    vector<skill_type> sks = _trained_skills();
    for (int i = 0; i < n; ++i)
        _add_item(v, dce_make_skill_potion(sks[min(i, (int)sks.size() - 1)], 1));
}

static void _gold(CrawlVector &v, int grade, int mult = 1)
{
    _add(v, "gold", "", (15 + random2(15)) * (grade + 1) * (grade + 1)
                        * _floor() * mult);
}

static void _unknown_recipe(CrawlVector &v, const vector<const char *> &ids)
{
    for (const char *id : ids)
        if (!dce_knows_recipe(id))
        {
            _add(v, "recipe", id, 1);
            return;
        }
}

static void _consumables(CrawlVector &v, int grade)
{
    _add_item(v, _rolled(OBJ_POTIONS, POT_HEAL_WOUNDS, ISPEC_GOOD_ITEM,
                         1 + (grade + 1) / 2));
    _add_item(v, _rolled(OBJ_POTIONS, POT_CURING, ISPEC_GOOD_ITEM, 1 + grade / 2));
    _add_item(v, _rolled(OBJ_SCROLLS, coinflip() ? SCR_TELEPORTATION
                                                 : SCR_BLINKING,
                         ISPEC_GOOD_ITEM, 1 + grade / 2));
}

static void _roll_contents(CrawlVector &v, int grade, const string &cat)
{
    _box_taken_spells.clear();
    if (cat == "Adventurer")
    {
        _consumables(v, grade);
        item_def a = _apparel(grade);
        if (a.defined())
            _add_item(v, a);
        else
            _add_item(v, dce_make_trap_kit(1 + grade));
        if (grade >= BOX_SILVER)
            _gold(v, grade);
        if (grade >= BOX_GOLD)
            _skill_potions(v, 1);
    }
    else if (cat == "Explorer")
    {
        _add_item(v, _rolled(OBJ_SCROLLS, SCR_REVELATION, ISPEC_GOOD_ITEM, 1 + grade));
        _add_item(v, _rolled(OBJ_SCROLLS, SCR_TELEPORTATION, ISPEC_GOOD_ITEM, 1 + grade));
        _add_item(v, _rolled(OBJ_POTIONS, POT_HEAL_WOUNDS, ISPEC_GOOD_ITEM, 1 + grade));
        _add_item(v, _rolled(OBJ_POTIONS, POT_CURING, ISPEC_GOOD_ITEM, 1));
        _add(v, "material", "scrap", 1 + grade);
        if (grade >= BOX_SILVER)
            _gold(v, grade);
    }
    else if (cat == "Weapon" || cat == "Unarmed")
    {
        const skill_type sk = cat == "Unarmed" ? SK_UNARMED_COMBAT
                                               : _best_melee_skill();
        if (sk == SK_UNARMED_COMBAT)
        {
            _add_item(v, _brawler_ring(3));
            _add_item(v, dce_make_skill_potion(SK_UNARMED_COMBAT, 1));
            if (grade >= BOX_GOLD)
                _add_item(v, dce_make_skill_potion(SK_UNARMED_COMBAT, 1));
            item_def gl = _rolled(OBJ_ARMOUR, ARM_GLOVES, ISPEC_GOOD_ITEM);
            if (gl.defined() && can_equip_item(gl))
                _add_item(v, gl);
        }
        else
        {
            _add_item(v, _melee_weapon(grade, sk));
            _add(v, "material", "weapon_kit", 1 + grade / 2);
            if (grade >= BOX_GOLD)
                _add_item(v, dce_make_skill_potion(sk, 1));
        }
        if (grade >= BOX_SILVER)
            _add(v, "enhance", "weapon", 1);
    }
    else if (cat == "Ranged Weapon")
    {
        _add_item(v, _ranged_weapon(grade));
        if (grade >= BOX_SILVER)
            _add_item(v, _ranged_weapon(max(0, grade - 1)));
        if (grade >= BOX_GOLD)
            _add_item(v, dce_make_skill_potion(
                you.skill_points[SK_THROWING] > you.skill_points[SK_RANGED_WEAPONS]
                    ? SK_THROWING : SK_RANGED_WEAPONS, 1));
    }
    else if (cat == "Apparel")
    {
        _add_item(v, _apparel(grade));
        if (grade >= BOX_SILVER)
            _add_item(v, _apparel(max(0, grade - 1)));
        _add(v, "material", "armour_kit", 1 + grade / 2);
        if (grade >= BOX_GOLD)
            _add(v, "enhance", "armour", 1);
    }
    else if (cat == "Magic")
    {
        _add_item(v, dce_make_tome(_box_spell(grade)));
        _add_item(v, dce_make_spell_scroll(_box_spell(grade + 1), 1 + grade / 2));
        _add_item(v, _rolled(OBJ_POTIONS, POT_MAGIC, ISPEC_GOOD_ITEM, 1 + grade / 2));
        if (grade >= BOX_SILVER)
        {
            _add_item(v, _rolled(OBJ_WANDS, OBJ_RANDOM, ISPEC_GOOD_ITEM));
            _add_item(v, _spell_ring(grade));
        }
        if (grade >= BOX_GOLD)
            _add(v, "spell", "", _box_spell(grade + 1));
    }
    else if (cat == "Skill")
    {
        _skill_potions(v, 1 + grade / 2);
        if (grade >= BOX_GOLD)
            _add(v, "skill", "", _trained_skills()[0]);
    }
    else if (cat == "Crafting")
    {
        _unknown_recipe(v, { "antidote", "whetstone", "armour_patch",
                             "treats", "spike_trap", "carrier", "harness" });
        if (grade >= BOX_SILVER)
            _unknown_recipe(v, { "whetstone", "armour_patch", "carrier",
                                 "harness" });
        _add(v, "material", "hide", 2 + grade);
        _add(v, "material", "bone", 2 + grade);
        _add(v, "material", "spore", 1 + grade);
        if (grade >= BOX_GOLD)
            _add(v, "material", "weapon_kit", grade - 1);
    }
    else if (cat == "Engineering" || cat == "Ingenuity")
    {
        _add_item(v, dce_make_trap_kit(2 + grade));
        _unknown_recipe(v, { "spike_trap", "whetstone", "carrier" });
        _add(v, "material", "scrap", 2 + 2 * grade);
        if (grade >= BOX_SILVER)
            _add_item(v, _rolled(OBJ_WANDS, OBJ_RANDOM, ISPEC_GOOD_ITEM));
        if (grade >= BOX_GOLD || cat == "Ingenuity")
            _add_item(v, dce_make_skill_potion(SK_EVOCATIONS, 1));
    }
    else if (cat == "Companion")
    {
        _add_item(v, dce_make_treat(2 + grade));
        bool has_carrier = false;
        for (const auto &it : you.inv)
            if (it.defined() && it.is_type(OBJ_MISCELLANY, MISC_COMPANION_CARRIER))
                has_carrier = true;
        if (!has_carrier)
            _add_item(v, dce_make_carrier());
        _unknown_recipe(v, { "treats", "harness" });
        if (grade >= BOX_SILVER)
            _add(v, "material", "harness", 1);
    }
    else if (cat == "Quest")
    {
        _gold(v, grade, 2);
        _consumables(v, grade);
        if (grade >= BOX_SILVER)
            _add_item(v, coinflip() ? _apparel(grade) : _melee_weapon(grade, _best_melee_skill()));
        _skill_potions(v, 1);
    }
    else if (cat == "Challenge")
    {
        _gold(v, grade);
        const skill_type best = _trained_skills()[0];
        if (best >= SK_FIRST_MAGIC_SCHOOL && best <= SK_LAST_MAGIC)
            _add_item(v, dce_make_spell_scroll(_box_spell(grade), 2));
        else if (best == SK_RANGED_WEAPONS || best == SK_THROWING)
            _add_item(v, _ranged_weapon(grade));
        else
            _add_item(v, _melee_weapon(grade, _best_melee_skill()));
        _add_item(v, _rolled(OBJ_POTIONS, POT_HEAL_WOUNDS, ISPEC_GOOD_ITEM, 1 + grade));
        if (grade >= BOX_GOLD)
            _skill_potions(v, 1);
    }
    else // "Boss" and anything else
    {
        _gold(v, grade, 3);
        _skill_potions(v, 1 + grade / 2);
        const skill_type best = _trained_skills()[0];
        if (best == SK_UNARMED_COMBAT)
            _add_item(v, _brawler_ring(3));
        else if (best >= SK_FIRST_MAGIC_SCHOOL && best <= SK_LAST_MAGIC)
            _add_item(v, dce_make_tome(_box_spell(grade + 1)));
        else if (best == SK_RANGED_WEAPONS || best == SK_THROWING)
            _add_item(v, _ranged_weapon(grade));
        else
            _add_item(v, coinflip() ? _apparel(grade)
                                    : _melee_weapon(grade, _best_melee_skill()));
        if (grade >= BOX_GOLD)
            _add(v, "skill", "", best);
        if (grade >= BOX_PLATINUM)
        {
            item_def art;
            for (int t = 0; t < 12 && !is_artefact(art); ++t)
                art = _rolled(random_choose(OBJ_WEAPONS, OBJ_ARMOUR,
                                            OBJ_JEWELLERY),
                              OBJ_RANDOM, ISPEC_RANDART);
            _add_item(v, art);
            _add(v, "ability", "", 0);
        }
        if (grade >= BOX_LEGENDARY)
            _add(v, "ability", "", 0);
    }

    if (v.empty())
        _add_item(v, _rolled(OBJ_POTIONS, POT_HEAL_WOUNDS, ISPEC_GOOD_ITEM, 2));
}

item_def dsys_make_box_item(int grade, const string &category,
                            const string &reason)
{
    item_def box;
    box.base_type = OBJ_MISCELLANY;
    box.sub_type  = MISC_REWARD_BOX;
    box.quantity  = 1;
    box.plus      = max(0, min((int)BOX_CELESTIAL, grade));
    box.flags    |= ISFLAG_IDENTIFIED;
    box.rnd       = 1 + random2(255);
    // "Adventurer:explore": shown as an Adventurer box, filled with
    // exploration and survival supplies.
    const auto colon = category.find(':');
    const string shown = category.substr(0, colon);
    const string profile = colon == string::npos ? shown
                           : category.substr(colon + 1) == "explore"
                             ? string("Explorer") : shown;
    box.props[BOX_REASON_KEY] = reason;
    box.props[BOX_CAT_KEY] = shown;
    box.props[BOX_ITEMS_KEY].new_vector(SV_HASH);
    _roll_contents(box.props[BOX_ITEMS_KEY].get_vector(), box.plus, profile);
    return box;
}

void dsys_give_box(int grade, const string &category, const string &reason)
{
    if (!in_bounds(you.pos()))
        return;
    item_def box = dsys_make_box_item(grade, category, reason);
    mprf(MSGCH_GOD, "<yellow>The System awards you a %s.</yellow>",
         dsys_box_name(box).c_str());
    dce_guide_topic("boxes");
    if (inv_count() < ENDOFPACK && move_item_to_inv(box, true))
        return;
    // Never on the floor: the System holds it until there's room.
    if (!you.props.exists(BOX_QUEUE_KEY))
        you.props[BOX_QUEUE_KEY].new_vector(SV_ITEM);
    you.props[BOX_QUEUE_KEY].get_vector().push_back(box);
    mpr("Your pack is full; the System will hold it until you make room.");
}

void dsys_deliver_held_boxes()
{
    if (!you.props.exists(BOX_QUEUE_KEY))
        return;
    CrawlVector &q = you.props[BOX_QUEUE_KEY].get_vector();
    while (!q.empty() && inv_count() < ENDOFPACK)
    {
        item_def box = q[0].get_item();
        if (!move_item_to_inv(box, true))
            break;
        mprf("The System delivers your %s.", dsys_box_name(box).c_str());
        q.erase(0);
    }
    if (q.empty())
        you.props.erase(BOX_QUEUE_KEY);
}

int dsys_unopened_box_count()
{
    int n = 0;
    for (const auto &it : you.inv)
        if (it.defined() && it.is_type(OBJ_MISCELLANY, MISC_REWARD_BOX)
            && !_opened(it))
        {
            ++n;
        }
    return n;
}

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

static void _exceptional_ability()
{
    static const mutation_type gifts[] =
    {
        MUT_REGENERATION, MUT_NIGHTSTALKER, MUT_MANA_SHIELD,
        MUT_HEAT_RESISTANCE, MUT_COLD_RESISTANCE, MUT_SHOCK_RESISTANCE,
        MUT_POISON_RESISTANCE, MUT_NO_POTION_HEAL, // placeholder, filtered
    };
    for (int t = 0; t < 20; ++t)
    {
        const mutation_type m = RANDOM_ELEMENT(gifts);
        if (m == MUT_NO_POTION_HEAL || you.get_mutation_level(m) >= 2)
            continue;
        if (perma_mutate(m, 1, "a reward box"))
        {
            mprf(MSGCH_INTRINSIC_GAIN, "The box grants you an exceptional "
                 "ability.");
            return;
        }
    }
    you.add_gold(200);
    mpr("The box holds a heavy purse instead.");
}

static void _enhance(const string &what)
{
    item_def *it = what == "weapon" ? you.weapon() : you.body_armour();
    const bool eligible = it && !is_artefact(*it)
        && (what == "weapon"
            ? is_weapon(*it) && it->plus < MAX_WPN_ENCHANT
            : it->plus < armour_max_enchant(*it));
    if (!eligible)
    {
        dce_add_material(what == "weapon" ? "weapon_kit" : "armour_kit", 1);
        mprf("You receive %s for later.",
             what == "weapon" ? "a weapon upgrade component"
                              : "an armour upgrade component");
        return;
    }
    it->plus++;
    mprf("%s is enhanced to %+d.",
         uppercase_first(it->name(DESC_YOUR, false, false, false)).c_str(),
         it->plus);
    you.wield_change = true;
    you.redraw_armour_class = true;
}

/// Deliver one non-item entry. Items are handled by the caller.
static void _deliver_entry(const CrawlHashTable &e)
{
    const string kind = e["kind"].get_string();
    const int n = e.exists("n") ? e["n"].get_int() : 0;
    const string what = e.exists("what") ? e["what"].get_string() : "";
    if (kind == "gold")
    {
        you.add_gold(n);
        mprf("You find %d gold.", n);
    }
    else if (kind == "skill")
    {
        const skill_type sk = static_cast<skill_type>(n);
        if (!is_useless_skill(sk) && you.skills[sk] < MAX_SKILL_LEVEL)
        {
            set_skill_level(sk, you.skills[sk] + 1, true);
            mprf(MSGCH_INTRINSIC_GAIN, "Your %s skill advances to %d.",
                 skill_name(sk), you.skills[sk]);
        }
    }
    else if (kind == "spell")
    {
        const spell_type sp = static_cast<spell_type>(n);
        mprf(MSGCH_INTRINSIC_GAIN, "Knowledge of %s floods into your mind.",
             spell_title(sp));
        library_add_spells({ sp }, true);
        if (!you.has_spell(sp) && you.spell_no < MAX_KNOWN_SPELLS
            && spell_difficulty(sp) <= player_spell_levels())
        {
            add_spell_to_memory(sp);
            mprf("You memorise %s.", spell_title(sp));
        }
        else if (!you.has_spell(sp))
            mpr("You'll be able to memorise it once you have room.");
    }
    else if (kind == "recipe")
        dce_learn_recipe(what);
    else if (kind == "material")
    {
        dce_add_material(what, n);
        mprf("You receive %s.", dce_material_name(what, n).c_str());
    }
    else if (kind == "enhance")
        _enhance(what);
    else if (kind == "ability")
        _exceptional_ability();
}

/// Boxes from older saves held a plain list of items (a choice of one);
/// they now deliver everything they hold.
static void _upgrade_old_box(item_def &box)
{
    if (!box.props.exists(BOX_ITEMS_KEY))
    {
        box.props[BOX_ITEMS_KEY].new_vector(SV_HASH);
        _roll_contents(box.props[BOX_ITEMS_KEY].get_vector(), box.plus,
                       _category(box));
        return;
    }
    CrawlVector &old = box.props[BOX_ITEMS_KEY].get_vector();
    if (old.get_type() != SV_ITEM)
        return;
    vector<item_def> items;
    for (const auto &e : old)
        items.push_back(e.get_item());
    box.props.erase(BOX_ITEMS_KEY);
    CrawlVector &v = box.props[BOX_ITEMS_KEY].new_vector(SV_HASH);
    for (item_def it : items)
    {
        _sanitise(it);
        _add_item(v, it);
    }
}

/// Move what's in the box to the pack; return how many items remain.
static int _collect(item_def &box)
{
    _upgrade_old_box(box);
    CrawlVector &v = box.props[BOX_ITEMS_KEY].get_vector();
    CrawlVector left;
    for (const auto &entry : v)
    {
        const CrawlHashTable &e = entry.get_table();
        if (e["kind"].get_string() != "item")
        {
            _deliver_entry(e);
            continue;
        }
        item_def it = e["item"].get_item();
        seen_item(it);
        const string name = it.name(DESC_A);
        if (move_item_to_inv(it, true))
            mprf("You take %s.", name.c_str());
        else
            left.push_back(entry);
    }
    v = left;
    return v.size();
}

static bool _open_one(item_def &box, bool quiet_intro)
{
    if (!quiet_intro)
        mprf("You open the %s.", dsys_box_name(box).c_str());
    box.props[BOX_OPENED_KEY] = true;
    take_note(Note(NOTE_MESSAGE, 0, 0, "Opened " + dsys_box_name(box)));
    const int left = _collect(box);
    if (left)
    {
        mprf(MSGCH_WARN, "%d item%s won't fit in your pack. They'll wait in the "
             "opened box until you make room.", left, left == 1 ? "" : "s");
        return false;
    }
    return true;
}

bool dsys_open_box(item_def &box)
{
    if (_opened(box))
    {
        const int before = box.props[BOX_ITEMS_KEY].get_vector().size();
        const int left = _collect(box);
        if (!left)
        {
            mpr("The box is empty now; you throw it away.");
            dec_inv_item_quantity(box.link, 1);
            return true;
        }
        if (left == before)
            mpr("You still have no room for what's left in the box.");
        return left != before;
    }
    if (!dce_in_safe_room())
    {
        mpr("Reward boxes only open inside a safe room.");
        dce_guide_topic("boxes");
        return false;
    }
    if (dsys_unopened_box_count() > 1
        && yesno(make_stringf("Open all %d of your boxes?",
                              dsys_unopened_box_count()).c_str(), true, 'n'))
    {
        return dsys_open_all_boxes() > 0;
    }
    if (_open_one(box, false))
        dec_inv_item_quantity(box.link, 1);
    return true;
}

int dsys_open_all_boxes()
{
    if (!dce_in_safe_room())
    {
        mpr("Reward boxes only open inside a safe room.");
        return 0;
    }
    int opened = 0;
    for (int slot = 0; slot < ENDOFPACK; ++slot)
    {
        item_def &it = you.inv[slot];
        if (!it.defined() || !it.is_type(OBJ_MISCELLANY, MISC_REWARD_BOX)
            || _opened(it))
        {
            continue;
        }
        ++opened;
        if (_open_one(it, false))
            dec_inv_item_quantity(slot, 1);
    }
    if (opened)
    {
        you.turn_is_over = true;
        dsys_say(opened > 1 ? "Christmas came early. Don't get used to it."
                            : "Enjoy. We already have the footage.");
    }
    else
        mpr("You have no unopened boxes.");
    return opened;
}

void dsys_terminal_death()
{
    const int n = dsys_unopened_box_count()
        + (you.props.exists(BOX_QUEUE_KEY)
           ? (int)you.props[BOX_QUEUE_KEY].get_vector().size() : 0);
    if (n)
    {
        take_note(Note(NOTE_MESSAGE, 0, 0,
                       make_stringf("%d unopened reward box%s destroyed", n,
                                    n == 1 ? " was" : "es were")));
    }
    for (auto &it : you.inv)
        if (it.defined() && it.is_type(OBJ_MISCELLANY, MISC_REWARD_BOX)
            && !_opened(it))
        {
            it.clear();
        }
    you.props.erase(BOX_QUEUE_KEY);
}

string dsys_box_description(const item_def &box)
{
    string out = make_stringf("A %s, delivered by the System. ",
                              dsys_box_name(box).c_str());
    if (box.props.exists(BOX_REASON_KEY))
    {
        out += make_stringf("It was awarded for: %s. ",
                            box.props[BOX_REASON_KEY].get_string().c_str());
    }
    if (_opened(box))
    {
        out += "Still inside, waiting for room in your pack:\n";
        for (const auto &entry : box.props[BOX_ITEMS_KEY].get_vector())
        {
            const CrawlHashTable &e = entry.get_table();
            if (e["kind"].get_string() == "item")
                out += "  " + e["item"].get_item().name(DESC_A) + "\n";
        }
        out += "Evoke it to collect them.";
        return out;
    }
    out += make_stringf("Its grade is %s: grades run Bronze, Silver, Gold, "
                        "Platinum, Legendary, Celestial. Its contents were "
                        "sealed when it was awarded and opening it gives you "
                        "all of them. It only opens inside a safe room, can't "
                        "be dropped, and is lost if you die with it unopened.",
                        dsys_box_tier_name(box.plus));
    return out;
}
