/**
 * @file
 * @brief Survivor supplies and the practical skills that use them:
 *        medical dressings (Medicine field treatment), antidotes, cooked
 *        rations (Cooking) and the notebook.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include "files.h"

#include "coordit.h"

#include "act-iter.h"
#include "delay.h"
#include "english.h"
#include "env.h"
#include "item-name.h"
#include "item-prop.h"
#include "item-status-flag-type.h"
#include "items.h"
#include "menu.h"
#include "message.h"
#include "mon-util.h"
#include "monster.h"
#include "output.h"
#include "player.h"
#include "prompt.h"
#include "scroller.h"
#include "stringutil.h"

#define SUPPLY_KEY      "dce_supply"
#define USES_KEY        "dce_uses"
#define RATION_KEY      "dce_ration_regen"   // item: regeneration bonus %
#define FOOD_PCT_KEY    "dce_food_regen"     // you: active food bonus %
#define FOOD_UNTIL_KEY  "dce_food_until"     // you: elapsed_time it ends

namespace
{
    struct supply_def
    {
        const char *kind, *one, *many, *desc;
    };
}

static const supply_def supplies[] =
{
    { "dressing", "medical dressing", "medical dressings",
      "Sterile gauze, tape and a pad. Field treatment takes 20 time units "
      "(30 with Enhanced Field Treatment) and restores 4 + Medicine health; "
      "taking damage interrupts it. Works on you or an adjacent organic "
      "companion." },
    { "antidote", "antidote", "antidotes",
      "Neutralises poison in your blood. It does not restore health." },
    { "notebook", "notebook", "notebooks",
      "Your own notes: what you've found, where it was and who you've met. "
      "Reading it takes no time." },
    { "ration", "cooked ration", "cooked rations",
      "Properly cooked meat. Restores 3 health and quickens natural "
      "recovery for 100 turns. A second ration doesn't add to the first." },
};

static const supply_def *_supply(const string &kind)
{
    for (const auto &s : supplies)
        if (kind == s.kind)
            return &s;
    return nullptr;
}

string dce_supply_kind(const item_def &item)
{
    if (!item.is_type(OBJ_MISCELLANY, MISC_SUPPLY) || !item.props.exists(SUPPLY_KEY))
        return "";
    return item.props[SUPPLY_KEY].get_string();
}

item_def dce_make_supply(const string &kind, int n)
{
    item_def it;
    it.base_type = OBJ_MISCELLANY;
    it.sub_type = MISC_SUPPLY;
    it.quantity = 1;
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255);
    it.props[SUPPLY_KEY] = kind;
    it.props[USES_KEY] = max(1, n);
    if (kind == "ration")
        it.props[RATION_KEY] = 10 + 2 * dce_pskill("cooking");
    return it;
}

void dce_give_supply(const string &kind, int n)
{
    if (n <= 0)
        return;
    item_def it = dce_make_supply(kind, n);
    if (!dce_merge_into_pack(it, true) && !move_item_to_inv(it, true))
        copy_item_to_grid(it, you.pos());
}

int dce_supply_count(const string &kind)
{
    int n = 0;
    for (const item_def &it : you.inv)
        if (it.defined() && dce_supply_kind(it) == kind)
            n += dce_item_uses(it);
    return n;
}

static item_def *_held_supply(const string &kind)
{
    for (item_def &it : you.inv)
        if (it.defined() && dce_supply_kind(it) == kind)
            return &it;
    return nullptr;
}

static void _use_one(item_def &item)
{
    const int left = dce_item_uses(item) - 1;
    if (left <= 0)
        dec_inv_item_quantity(item.link, 1);
    else
        item.props[USES_KEY] = left;
}

// Workshop notes: a supply whose kind names the recipe it teaches.
#define NOTES_PREFIX "recipe:"

static string _notes_recipe(const item_def &item)
{
    const string kind = dce_supply_kind(item);
    return starts_with(kind, NOTES_PREFIX) ? kind.substr(strlen(NOTES_PREFIX))
                                           : "";
}

item_def dce_make_recipe_notes(const string &id)
{
    return dce_make_supply(NOTES_PREFIX + id, 1);
}

string dce_supply_name(const item_def &item)
{
    const string notes = _notes_recipe(item);
    if (!notes.empty())
    {
        const int n = dce_item_uses(item);
        return make_stringf("%sworkshop notes: %s", n > 1
                            ? make_stringf("%d copies of ", n).c_str() : "",
                            dce_recipe_name(notes).c_str());
    }
    const supply_def *s = _supply(dce_supply_kind(item));
    if (!s)
        return "supplies";
    const int n = dce_item_uses(item);
    if (dce_supply_kind(item) == "notebook")
        return s->one;
    return n == 1 ? string(s->one) : make_stringf("%d %s", n, s->many);
}

string dce_supply_description(const item_def &item)
{
    const string notes = _notes_recipe(item);
    if (!notes.empty())
    {
        return make_stringf("Someone's careful workshop notes: how to make %s "
                            "at a workbench. Reading them teaches the recipe "
                            "for good.%s", dce_recipe_summary(notes).c_str(),
                            dce_knows_recipe(notes)
                            ? " You already know it." : "");
    }
    const supply_def *s = _supply(dce_supply_kind(item));
    return s ? s->desc : "";
}

// ---------------------------------------------------------------------------
// Medicine: field treatment
// ---------------------------------------------------------------------------

/// Whether a creature can be treated with a dressing: organic, living.
static bool _treatable(const monster &m)
{
    return m.holiness() & (MH_NATURAL | MH_PLANT)
           && !(m.holiness() & (MH_UNDEAD | MH_NONLIVING));
}

class FieldDressingDelay : public Delay
{
    mid_t patient;      // MID_PLAYER for yourself
    int heal;
    int hp_seen;
    bool hurt = false;

    bool invalidated() override
    {
        if (you.hp < hp_seen)
        {
            mpr("You're hit, and the treatment is ruined.");
            return true;
        }
        hp_seen = you.hp;
        if (patient != MID_PLAYER)
        {
            monster *m = monster_by_mid(patient);
            if (!m || !m->alive() || !adjacent(m->pos(), you.pos()))
            {
                mpr("Your patient is no longer beside you.");
                return true;
            }
        }
        return false;
    }

    void tick() override
    {
        mprf(MSGCH_MULTITURN_ACTION, "You keep working on the dressing.");
    }

    void finish() override
    {
        if (you.hp < hp_seen)
        {
            mpr("You're hit, and the treatment is ruined.");
            return;
        }
        int healed = 0;
        string who = "yourself";
        if (patient == MID_PLAYER)
        {
            healed = min(heal, you.hp_max - you.hp);
            inc_hp(heal);
        }
        else if (monster *m = monster_by_mid(patient))
        {
            healed = min(heal, m->max_hit_points - m->hit_points);
            m->heal(heal);
            who = m->name(DESC_THE);
        }
        mprf("You finish dressing the wounds of %s (%d health restored).",
             who.c_str(), healed);
        // A successful practical task: 4 practice, if it treated a real wound.
        if (healed > 0)
            dce_add_practice("medicine", 4);
        if (patient != MID_PLAYER && healed > 0)
            if (monster *m = monster_by_mid(patient))
                dce_note_treated(*m);
    }
public:
    FieldDressingDelay(int dur, mid_t who, int amount)
        : Delay(dur), patient(who), heal(amount), hp_seen(you.hp)
    { }

    const char *name() const override
    {
        return "field_dressing";
    }
};

static bool _dress_wounds(item_def &item)
{
    // Who needs it: you, or a hurt organic creature beside you that would
    // accept treatment (a companion or a creature that isn't hostile).
    vector<monster *> patients;
    for (adjacent_iterator ai(you.pos()); ai; ++ai)
    {
        monster *m = monster_at(*ai);
        if (m && you.can_see(*m) && m->attitude != ATT_HOSTILE && _treatable(*m)
            && m->hit_points < m->max_hit_points && !m->is_firewood())
        {
            patients.push_back(m);
        }
    }
    const bool self = you.hp < you.hp_max;
    if (!self && patients.empty())
    {
        mpr("Nobody here needs a dressing.");
        return false;
    }
    mid_t who = MID_PLAYER;
    if (!patients.empty())
    {
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry("Treat whom?", MEL_TITLE));
        int key = 'a';
        if (self)
        {
            menu.add_entry(new MenuEntry(make_stringf("yourself (%d/%d)",
                                         you.hp, you.hp_max), MEL_ITEM, 1, key++));
        }
        for (monster *m : patients)
        {
            menu.add_entry(new MenuEntry(make_stringf("%s (%s)",
                m->name(DESC_THE).c_str(),
                get_damage_level_string(m->holiness(), mons_get_damage_level(*m)).c_str()), MEL_ITEM, 1, key++));
        }
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
            return false;
        const int idx = sel[0]->hotkeys[0] - 'a' - (self ? 1 : 0);
        if (idx >= 0)
            who = patients[idx]->mid;
    }
    // Enhanced Field Treatment (Medicine 5, permanent): +50%, 30 units.
    const bool enhanced = dce_pskill_rank("medicine") >= 5;
    int heal = 4 + dce_pskill("medicine");
    int aut = 20;
    if (enhanced)
        heal = heal * 3 / 2, aut = 30;
    _use_one(item); // the dressing is used up when treatment begins
    mprf("You start applying a dressing%s.",
         enhanced ? " with practised care" : "");
    const int turns = max(1, div_rand_round(aut * 10, max(1, player_speed() * 10)));
    start_delay<FieldDressingDelay>(turns, who, heal);
    return true;
}

// ---------------------------------------------------------------------------
// Antidote, rations, notebook
// ---------------------------------------------------------------------------

static bool _drink_antidote(item_def &item)
{
    if (!you.duration[DUR_POISONING])
    {
        mpr("You aren't poisoned.");
        return false;
    }
    _use_one(item);
    you.duration[DUR_POISONING] = 0;
    you.props.erase("dce_poisoned_by");
    mpr("The antidote burns going down, and the poison is gone.");
    you.redraw_hit_points = true;
    return true;
}

static bool _eat_ration(item_def &item)
{
    const int pct = item.props.exists(RATION_KEY) ? item.props[RATION_KEY].get_int()
                                                   : 10;
    _use_one(item);
    inc_hp(3);
    const int now = you.props.exists(FOOD_UNTIL_KEY)
                    && you.props[FOOD_UNTIL_KEY].get_int() > you.elapsed_time
                    ? you.props[FOOD_PCT_KEY].get_int() : 0;
    // Identical food buffs don't stack: the better one runs for 100 turns.
    you.props[FOOD_PCT_KEY] = max(now, pct);
    you.props[FOOD_UNTIL_KEY] = you.elapsed_time + 1000;
    mprf("You eat the ration. You feel your body getting on with healing "
         "(+%d%% recovery).", max(now, pct));
    return true;
}

int dce_food_regen_bonus()
{
    if (!you.props.exists(FOOD_UNTIL_KEY)
        || you.props[FOOD_UNTIL_KEY].get_int() <= you.elapsed_time)
    {
        return 0;
    }
    return you.props[FOOD_PCT_KEY].get_int();
}

string dce_notebook_text()
{
    string out = "<white>Notebook</white>\n";
    const string occ = dce_occupation_name();
    if (!occ.empty())
        out += make_stringf("<darkgrey>Before all this: %s.</darkgrey>\n", occ.c_str());
    out += "\n<white>Places</white>\n";
    int known = 0;
    if (dce_world_game())
    {
        for (int m = 0; m < dce_world_map_count(); ++m)
        {
            if (dce_map_floor(m) != dce_floor_here()
                || !is_existing_level(dce_map_level(m)))
            {
                continue;
            }
            vector<string> ways;
            for (int l = 0; l < dce_link_count(); ++l)
            {
                int a, b, kind;
                dce_link_ends(l, a, b, kind);
                if ((a != m && b != m) || !dce_link_known(make_stringf("L%d", l)))
                    continue;
                const int o = a == m ? b : a;
                ways.push_back(make_stringf("%s to %s", dce_passage_kind_name(kind),
                    dce_district_display_name(dce_map_district(o)).c_str()));
            }
            out += make_stringf("  %s (map %d)%s%s\n",
                dce_district_display_name(dce_map_district(m)).c_str(), m,
                ways.empty() ? "" : ": ",
                comma_separated_line(ways.begin(), ways.end(), "; ", "; ").c_str());
            ++known;
        }
    }
    if (!known)
        out += "  Nothing written yet.\n";
    const vector<pair<string, string>> people = dce_social_notes();
    if (!people.empty())
    {
        out += "\n<white>People and creatures</white>\n";
        for (const auto &p : people)
            out += make_stringf("  %s: %s\n", p.first.c_str(), p.second.c_str());
    }
    out += make_stringf("\n<white>Deeds</white>\n  %s\n",
                        dsys_achievement_summary().c_str());
    return out;
}

static void _read_notebook()
{
    formatted_scroller fs(FS_EASY_EXIT);
    fs.add_formatted_string(formatted_string::parse_string(dce_notebook_text()));
    fs.show();
}

/// Using a supply item (evoke.cc). false if nothing happened (no time).
bool dce_use_supply(item_def &item)
{
    const string kind = dce_supply_kind(item);
    if (kind == "dressing")
        return _dress_wounds(item);
    if (kind == "antidote")
        return _drink_antidote(item);
    if (kind == "ration")
        return _eat_ration(item);
    if (kind == "notebook")
    {
        _read_notebook();
        return false;  // reading your own notes takes no time
    }
    const string notes = _notes_recipe(item);
    if (!notes.empty())
    {
        if (dce_knows_recipe(notes))
        {
            mprf("You already know how to make %s.",
                 dce_recipe_name(notes).c_str());
            return false;
        }
        mpr("You work through the notes, step by step.");
        dce_learn_recipe(notes);
        _use_one(item);
        return true;
    }
    mpr("You can't think what to do with that.");
    return false;
}

/// Field treatment from the ability list: uses a held dressing.
bool dce_field_treatment()
{
    item_def *d = _held_supply("dressing");
    if (!d)
    {
        mpr("You have no medical dressings.");
        return false;
    }
    return _dress_wounds(*d);
}
