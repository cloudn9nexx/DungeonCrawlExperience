/**
 * @file
 * @brief Discoveries that change a crawler's development: skill potions
 *        (permanent skill), spell tomes (permanent spell), spell scrolls (one
 *        cast, nothing learned), equipment that grants skill or a spell only
 *        while worn, and spike traps the crawler sets.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "beam.h"
#include "viewchar.h"

#include "coordit.h"
#include "env.h"
#include "item-name.h"
#include "item-prop.h"
#include "item-status-flag-type.h"
#include "items.h"
#include "message.h"
#include "prompt.h"
#include "mon-tentacle.h"
#include "monster.h"
#include "player.h"
#include "player-equip.h"
#include "random.h"
#include "skills.h"
#include "spl-book.h"
#include "spl-cast.h"
#include "spl-util.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "trap-def.h"
#include "traps.h"
#include "view.h"

#define SKILL_KEY        "dce_skill"
#define LEVELS_KEY       "dce_levels"
#define SPELL_KEY        "dce_spell"
#define STACK_KEY        "dce_stack_key"
#define BONUS_SK_KEY     "dce_bonus_skill"
#define BONUS_N_KEY      "dce_bonus_amount"
#define GRANT_KEY        "dce_grant_spell"
#define USES_KEY         "dce_uses"
#define GRANTED_KEY      "dce_granted_spells"   // you.props: spells on loan

// ---------------------------------------------------------------------------
// Making the items
// ---------------------------------------------------------------------------

item_def dce_make_skill_potion(skill_type sk, int levels)
{
    item_def it;
    it.base_type = OBJ_POTIONS;
    it.sub_type = POT_SKILL;
    it.quantity = 1;
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255); // appearance seed; saves reject 0
    it.props[SKILL_KEY] = (int)sk;
    it.props[LEVELS_KEY] = levels;
    it.props[STACK_KEY] = make_stringf("skill:%d:%d", (int)sk, levels);
    return it;
}

item_def dce_make_spell_scroll(spell_type spell, int qty)
{
    item_def it;
    it.base_type = OBJ_SCROLLS;
    it.sub_type = SCR_SPELL;
    it.quantity = max(1, qty);
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255); // appearance seed; saves reject 0
    it.props[SPELL_KEY] = (int)spell;
    it.props[STACK_KEY] = make_stringf("spell:%d", (int)spell);
    return it;
}

item_def dce_make_tome(spell_type spell)
{
    item_def it;
    it.base_type = OBJ_BOOKS;
    it.sub_type = BOOK_PARCHMENT;
    it.plus = spell;
    it.quantity = 1;
    it.rnd = 1 + random2(255);
    it.flags |= ISFLAG_IDENTIFIED;
    it.props["dce_tome"] = true;
    it.props["dce_name"] = make_stringf("tome of %s", spell_title(spell));
    return it;
}

void dce_set_item_skill_bonus(item_def &item, skill_type sk, int amount)
{
    item.props[BONUS_SK_KEY] = (int)sk;
    item.props[BONUS_N_KEY] = amount;
}

void dce_set_item_granted_spell(item_def &item, spell_type spell)
{
    item.props[GRANT_KEY] = (int)spell;
}

item_def dce_make_trap_kit(int qty)
{
    item_def it;
    it.base_type = OBJ_MISCELLANY;
    it.sub_type = MISC_TRAP_KIT;
    it.quantity = 1;
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255); // appearance seed; saves reject 0
    it.props[USES_KEY] = max(1, qty);
    return it;
}

int dce_item_uses(const item_def &item)
{
    return item.props.exists(USES_KEY) ? item.props[USES_KEY].get_int() : 1;
}

bool dce_merge_into_pack(const item_def &item, bool quiet)
{
    if (item.base_type != OBJ_MISCELLANY
        || item.sub_type != MISC_TRAP_KIT && item.sub_type != MISC_BONDING_TREAT
           && item.sub_type != MISC_SUPPLY)
    {
        return false;
    }
    for (auto &held : you.inv)
    {
        if (!held.defined() || !held.is_type(OBJ_MISCELLANY, item.sub_type))
            continue;
        if (item.sub_type == MISC_SUPPLY
            && dce_supply_kind(held) != dce_supply_kind(item))
        {
            continue;
        }
        held.props[USES_KEY] = dce_item_uses(held) + dce_item_uses(item);
        if (!quiet)
            mprf("You add it to your %s.", held.name(DESC_PLAIN).c_str());
        return true;
    }
    return false;
}

string dce_item_name_extra(const item_def &item, const string &what)
{
    if (what == "potion")
    {
        const skill_type sk = item.props.exists(SKILL_KEY)
            ? static_cast<skill_type>(item.props[SKILL_KEY].get_int())
            : SK_FIGHTING;
        return make_stringf("potion of %s", skill_name(sk));
    }
    if (what == "scroll")
    {
        const spell_type sp = item.props.exists(SPELL_KEY)
            ? static_cast<spell_type>(item.props[SPELL_KEY].get_int())
            : SPELL_MAGIC_DART;
        return make_stringf("of %s", spell_title(sp));
    }
    switch (item.sub_type)
    {
    case MISC_TRAP_KIT:
        return make_stringf("spike trap kit (%d)", dce_item_uses(item));
    case MISC_SUPPLY:
        return dce_supply_name(item);
    case MISC_BONDING_TREAT:
        return make_stringf("bag of bonding treats (%d)", dce_item_uses(item));
    case MISC_COMPANION_CARRIER:
        if (item.props.exists("dce_carried_name"))
        {
            return make_stringf("companion carrier (holding %s)",
                item.props["dce_carried_name"].get_string().c_str());
        }
        return "companion carrier (empty)";
    default:
        return "crawler item";
    }
}

string dce_item_description(const item_def &item)
{
    string out;
    if (item.is_type(OBJ_POTIONS, POT_SKILL) && item.props.exists(SKILL_KEY))
    {
        const skill_type sk
            = static_cast<skill_type>(item.props[SKILL_KEY].get_int());
        out += make_stringf("Drinking it permanently raises your %s skill by "
                            "%d level%s.", skill_name(sk),
                            item.props[LEVELS_KEY].get_int(),
                            item.props[LEVELS_KEY].get_int() == 1 ? "" : "s");
    }
    if (item.is_type(OBJ_SCROLLS, SCR_SPELL) && item.props.exists(SPELL_KEY))
    {
        const spell_type sp
            = static_cast<spell_type>(item.props[SPELL_KEY].get_int());
        out += make_stringf("Reading it casts %s once (level %d), whether or "
                            "not you know the spell. It teaches you nothing.",
                            spell_title(sp), spell_difficulty(sp));
    }
    if (item.props.exists("dce_tome"))
    {
        out += "Reading a tome teaches its spell permanently. It stays known "
               "after the tome crumbles; it's memorised at once if you have "
               "the spell levels free.";
    }
    if (item.props.exists(BONUS_SK_KEY))
    {
        const skill_type sk
            = static_cast<skill_type>(item.props[BONUS_SK_KEY].get_int());
        out += make_stringf("While worn it adds %+d to your %s skill. The "
                            "bonus goes when it comes off; your own training "
                            "stays.", item.props[BONUS_N_KEY].get_int(),
                            skill_name(sk));
        if (sk == SK_UNARMED_COMBAT)
            out += " That makes your bare-handed attacks hit harder and more "
                   "often.";
    }
    if (item.props.exists(GRANT_KEY))
    {
        const spell_type sp
            = static_cast<spell_type>(item.props[GRANT_KEY].get_int());
        out += make_stringf(" While worn you can cast %s. Take it off and the "
                            "spell goes with it, unless you've learned it "
                            "yourself.", spell_title(sp));
    }
    if (item.is_type(OBJ_MISCELLANY, MISC_TRAP_KIT))
    {
        out += "Evoke it to set a spike trap on the floor where you stand. "
               "Hostile creatures that step on it are impaled; you and your "
               "companions know where it is. Kills it makes are yours.";
    }
    return out;
}

// ---------------------------------------------------------------------------
// Using them
// ---------------------------------------------------------------------------

void dce_quaff_skill_potion(const item_def &potion)
{
    if (!potion.props.exists(SKILL_KEY))
    {
        mpr("It tastes of nothing at all.");
        return;
    }
    const skill_type sk
        = static_cast<skill_type>(potion.props[SKILL_KEY].get_int());
    const int levels = max(1, potion.props[LEVELS_KEY].get_int());
    if (is_useless_skill(sk))
    {
        mprf("Knowledge of %s washes through you and finds nothing to hold "
             "on to.", skill_name(sk));
        return;
    }
    if (you.skills[sk] >= MAX_SKILL_LEVEL)
    {
        mprf("You already know everything there is to know about %s.",
             skill_name(sk));
        return;
    }
    if (dce_use_based_skills())
        dce_skill_gain_rank(skill_name(sk), levels);
    else
    {
        const int target = min(MAX_SKILL_LEVEL, you.skills[sk] + levels);
        // Keep partial progress towards the next level, on top of the gain.
        const int frac = you.skill(sk, 10, true) % 10;
        set_skill_level(sk, target + frac / 10.0, true);
    }
    mprf(MSGCH_INTRINSIC_GAIN, "Your %s skill rises to %d.", skill_name(sk),
         you.skills[sk]);
    you.redraw_armour_class = true;
    you.redraw_evasion = true;
    you.wield_change = true;
    dce_guide_topic("skills");
}

bool dce_read_spell_scroll(const item_def &scroll)
{
    if (!scroll.props.exists(SPELL_KEY))
    {
        mpr("The writing has faded.");
        return true;
    }
    const spell_type sp
        = static_cast<spell_type>(scroll.props[SPELL_KEY].get_int());
    // The scroll supplies the power, not the reader's training.
    const int pow = min(spell_power_cap(sp) ? spell_power_cap(sp) : 200,
                        max(calc_spell_power(sp),
                            20 + 4 * you.experience_level));
    dsys_note_action("magic");
    const spret r = your_spells(sp, pow, false);
    return r != spret::abort;
}

void dce_tome_read(const item_def &book)
{
    const vector<spell_type> spells = spells_in_book(book);
    if (spells.empty())
        return;
    const spell_type sp = spells[0];
    if (you.has_spell(sp))
    {
        mprf("You already know %s.", spell_title(sp));
        return;
    }
    mprf(MSGCH_INTRINSIC_GAIN, "The tome crumbles as its knowledge settles "
         "into you: you have learned %s.", spell_title(sp));
    if (you.spell_no < MAX_KNOWN_SPELLS
        && spell_difficulty(sp) <= player_spell_levels()
        && !spell_is_useless(sp, false, true))
    {
        add_spell_to_memory(sp);
        mprf("%s is ready to cast.", spell_title(sp));
    }
    else
    {
        mprf("You'll need free spell levels to memorise %s; it stays in your "
             "library until then.", spell_title(sp));
    }
    dce_guide_topic("skills");
}

// ---------------------------------------------------------------------------
// Equipment-granted skill and spells
// ---------------------------------------------------------------------------

int dce_equipment_skill_bonus(skill_type sk, int scale)
{
    int total = 0;
    for (const player_equip_entry &e : you.equipment.items)
    {
        if (e.melded || e.is_overflow || e.item < 0)
            continue;
        const item_def &it = e.get_item();
        if (!it.defined() || !it.props.exists(BONUS_SK_KEY))
            continue;
        if (it.props[BONUS_SK_KEY].get_int() == (int)sk)
            total += it.props[BONUS_N_KEY].get_int();
    }
    return total * scale;
}

/// Keep loaned spells in step with what's worn: equipment grants its spell
/// while worn; removing it takes the spell away unless the crawler has
/// learned it independently (from a tome or book).
void dce_equipment_changed()
{
    vector<int> worn;
    for (const player_equip_entry &e : you.equipment.items)
    {
        if (e.melded || e.is_overflow || e.item < 0)
            continue;
        const item_def &it = e.get_item();
        if (it.defined() && it.props.exists(GRANT_KEY))
            worn.push_back(it.props[GRANT_KEY].get_int());
    }
    if (worn.empty() && !you.props.exists(GRANTED_KEY))
        return;

    CrawlHashTable &loaned = you.props[GRANTED_KEY].get_table();
    // Withdraw spells whose items are gone.
    vector<string> drop;
    for (const auto &kv : loaned)
    {
        const int sp = atoi(kv.first.c_str());
        if (find(worn.begin(), worn.end(), sp) != worn.end())
            continue;
        drop.push_back(kv.first);
        const spell_type spell = static_cast<spell_type>(sp);
        if (you.spell_library[spell])
            continue; // learned it for real meanwhile
        if (you.has_spell(spell))
        {
            del_spell_from_memory(spell);
            mprf("You can no longer cast %s.", spell_title(spell));
        }
    }
    for (const string &k : drop)
        loaned.erase(k);
    // Lend spells for newly worn items.
    for (int sp : worn)
    {
        const spell_type spell = static_cast<spell_type>(sp);
        const string key = make_stringf("%d", sp);
        if (loaned.exists(key) || you.has_spell(spell))
            continue;
        if (you.spell_no >= MAX_KNOWN_SPELLS)
            continue;
        loaned[key] = true;
        // The ring holds the spell; it still takes up spell levels while
        // it's in your head.
        add_spell_to_memory(spell);
        mprf(MSGCH_INTRINSIC_GAIN, "While you wear it, you can cast %s.",
             spell_title(spell));
    }
    if (loaned.empty())
        you.props.erase(GRANTED_KEY);
}

// ---------------------------------------------------------------------------
// Spike traps
// ---------------------------------------------------------------------------

bool dce_player_trap(const coord_def &p)
{
    const trap_def *t = trap_at(p);
    return t && t->type == TRAP_SPEAR;
}

bool dce_set_trap(item_def &kit)
{
    const coord_def p = you.pos();
    if (env.grid(p) != DNGN_FLOOR || trap_at(p))
    {
        mpr("You need a stretch of bare floor to set a trap.");
        return false;
    }
    if (dce_safe_room_at(p))
    {
        mpr("Traps don't work inside a safe room.");
        return false;
    }
    trap_def ts;
    ts.pos = p;
    ts.type = TRAP_SPEAR;
    ts.ammo_qty = 1;
    env.trap[p] = ts;
    env.grid(p) = DNGN_TRAP_SPEAR;
    set_terrain_changed(p);
    env.map_knowledge(p).set_feature(DNGN_TRAP_SPEAR);
    const bool blast = kit.props.exists("dce_trap_blast");
    if (blast)
    {
        // Explosives Handling 5: choose a pressure or remote trigger.
        bool remote = false;
        if (dce_pskill_rank("explosives") >= 5)
        {
            remote = yesno("Wire it for remote detonation instead of a "
                           "pressure trigger?", true, 'n');
        }
        env.properties["dce_blast_traps"].get_table()[
            make_stringf("%d,%d", p.x, p.y)] = remote ? "remote" : "pressure";
        if (remote)
            mpr("You set a remote blast charge. Detonate it when the moment's right.");
        else
        {
            mpr("You set a blast charge at your feet. Lure something onto it, "
                "and don't stand next to it.");
        }
    }
    else
        mpr("You set a spike trap at your feet. Lure something onto it.");
    dce_guide_topic("traps");

    const int uses = dce_item_uses(kit) - 1;
    if (uses <= 0)
        dec_inv_item_quantity(kit.link, 1);
    else
        kit.props[USES_KEY] = uses;
    you.turn_is_over = true;
    return true;
}

// Older charges were stored as plain flags: those are pressure-triggered.
static bool _remote(const CrawlStoreValue &v)
{
    return v.get_type() == SV_STR && v.get_string() == "remote";
}

bool dce_blast_trap_at(const coord_def &p)
{
    return env.properties.exists("dce_blast_traps")
           && env.properties["dce_blast_traps"].get_table().exists(
                  make_stringf("%d,%d", p.x, p.y));
}

void dce_forget_blast_trap(const coord_def &p)
{
    if (env.properties.exists("dce_blast_traps"))
    {
        env.properties["dce_blast_traps"].get_table().erase(
            make_stringf("%d,%d", p.x, p.y));
    }
}

/// A player-made charge goes off: base damage +5% per Explosives Handling
/// rank. It hurts anything in the blast, the crawler and companions too.
static void _blast(const coord_def &p)
{
    const int floor = max(1, dce_floor_here());
    dce_forget_blast_trap(p);
    if (trap_def *t = trap_at(p))
        t->destroy(true);
    bolt beam;
    beam.name = "blast";
    beam.flavour = BEAM_FRAG;
    beam.glyph = dchar_glyph(DCHAR_FIRED_BURST);
    beam.colour = YELLOW;
    const int sides = (8 + 3 * floor) * (100 + 5 * dce_pskill("explosives")) / 100;
    beam.damage = dice_def(3, max(1, sides));
    beam.ex_size = 1;
    beam.source = beam.target = p;
    beam.thrower = KILL_YOU_MISSILE;
    beam.source_id = MID_PLAYER;
    beam.attitude = ATT_FRIENDLY;
    beam.aux_source = "blast charge";
    beam.is_explosion = true;
    if (you.see_cell(p))
        mpr("The blast charge goes off!");
    for (adjacent_iterator ai(p, false); ai; ++ai)
        if (monster *v = monster_at(*ai))
            dsys_note_cause(*v, "trap");
    beam.explode();
}

/// Remote Detonation: every remote charge in sight, one action.
bool dce_detonate_remote_charges()
{
    if (!env.properties.exists("dce_blast_traps"))
        return false;
    vector<coord_def> go;
    for (const auto &e : env.properties["dce_blast_traps"].get_table())
    {
        if (!_remote(e.second))
            continue;
        const vector<string> xy = split_string(",", e.first);
        const coord_def p(atoi(xy[0].c_str()), atoi(xy[1].c_str()));
        if (you.see_cell(p))
            go.push_back(p);
    }
    for (const coord_def &p : go)
    {
        if (monster *m = monster_at(p))
            dce_practice_against("explosives", m, false);
        _blast(p);
    }
    return !go.empty();
}

void dce_trap_triggered(trap_def &trap, actor &triggerer)
{
    if (triggerer.is_player())
    {
        mpr("You step carefully over your own spike trap.");
        return;
    }
    monster *m = triggerer.as_monster();
    if (!m || m->wont_attack() || m->airborne()
        || mons_is_tentacle_or_tentacle_segment(m->type))
    {
        return;
    }
    const int floor = max(1, dce_floor_here());
    // Trap Handling is the skill of setting traps well.
    const int dam = roll_dice(3, 6 + 2 * floor) + 2 * floor
                    + dce_pskill("trap_handling");
    const coord_def p = trap.pos;
    const string bkey = make_stringf("%d,%d", p.x, p.y);
    if (env.properties.exists("dce_blast_traps")
        && env.properties["dce_blast_traps"].get_table().exists(bkey))
    {
        if (_remote(env.properties["dce_blast_traps"].get_table()[bkey]))
        {
            return; // waits for the detonator
        }
        dsys_note_cause(*m, "trap");
        dce_practice_against("explosives", m, false);
        _blast(p);
        return;
    }
    if (you.see_cell(p))
    {
        mprf("Spikes burst up through %s!", m->name(DESC_THE).c_str());
    }
    dsys_note_cause(*m, "trap");
    dce_practice_against("trap_handling", m, false);
    // The spikes are spent either way.
    trap.destroy(true);
    m->hurt(&you, dam, BEAM_MISSILE, KILLED_BY_TRAP, "", "spike trap");
    if (m->alive())
    {
        m->add_ench(mon_enchant(ENCH_SLOW, &you, 30 + random2(30)));
        m->behaviour = BEH_SEEK;
        m->foe = MHITYOU;
    }
}
