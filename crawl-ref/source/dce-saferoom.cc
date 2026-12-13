/**
 * @file
 * @brief Safe rooms and what is inside them: beds, workbenches, healers,
 *        merchants (ordinary shops), the guide, and the Floor 3 guild where
 *        race and class are chosen. Also crafting: materials harvested from
 *        corpses, recipes, and upgrade components.
 *
 * Protection: every square of a placed safe room (interior and door) carries
 * FPROP_SAFE_ROOM, which is_sanctuary() also reports. The engine's
 * sanctuary rules then apply permanently there: hostile monsters will not
 * step in, nothing can harm a creature standing inside, a crawler inside
 * cannot harm anything, and harmful clouds and beams stop at the boundary.
 * Entering does not restore anything; beds and healers are used on purpose
 * and cost time or gold.
**/

#include "AppHdr.h"

#include "dsystem.h"
#include "travel.h"

#include <algorithm>
#include <queue>

#include "act-iter.h"
#include "artefact.h"
#include "coordit.h"
#include "describe.h"
#include "english.h"
#include "env.h"
#include "fprop.h"
#include "item-name.h"
#include "item-prop.h"
#include "items.h"
#include "job-def.h"
#include "jobs.h"
#include "mapmark.h"
#include "makeitem.h"
#include "menu.h"
#include "message.h"
#include "mon-util.h"
#include "monster.h"
#include "ng-setup.h"
#include "player.h"
#include "player-equip.h"
#include "player-stats.h"
#include "prompt.h"
#include "random.h"
#include "skills.h"
#include "species.h"
#include "spl-book.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"
#include "view.h"

#define TOPICS_TOLD     "dce_topics_told"
#define TOPICS_PENDING  "dce_topics_pending"
#define RECIPES_KEY     "dce_recipes"
#define MATERIALS_KEY   "dce_materials"
#define GUILD_KEY       "dce_guild_choice"
#define MET_GUIDE_KEY   "dce_met_guide"
#define LAST_SAFE_KEY   "dce_was_in_safe_room"

// ---------------------------------------------------------------------------
// Protection
// ---------------------------------------------------------------------------

bool dce_safe_room_at(const coord_def &p)
{
    return map_bounds(p) && testbits(env.pgrid(p), FPROP_SAFE_ROOM);
}

bool dce_in_safe_room()
{
    return in_bounds(you.pos()) && dce_safe_room_at(you.pos());
}

static string _facility_at(const coord_def &p)
{
    if (!in_bounds(p))
        return "";
    return env.markers.property_at(p, MAT_ANY, "dce_facility");
}

void dce_mark_safe_room(const coord_def &tl, const coord_def &br)
{
    // Flood fill the room from any facility or inhabitant, stopping at
    // walls and doors (doors are included, and protected).
    coord_def seed;
    for (rectangle_iterator ri(tl, br); ri; ++ri)
    {
        if (!_facility_at(*ri).empty() || monster_at(*ri))
        {
            for (adjacent_iterator ai(*ri); ai; ++ai)
            {
                if (ai->x >= tl.x && ai->x <= br.x && ai->y >= tl.y
                    && ai->y <= br.y && env.grid(*ai) == DNGN_FLOOR)
                {
                    seed = *ai;
                    break;
                }
            }
            if (!seed.origin())
                break;
        }
    }
    if (seed.origin())
        return;

    std::queue<coord_def> todo;
    todo.push(seed);
    env.pgrid(seed) |= FPROP_SAFE_ROOM;
    while (!todo.empty())
    {
        const coord_def c = todo.front();
        todo.pop();
        for (adjacent_iterator ai(c); ai; ++ai)
        {
            if (ai->x < tl.x || ai->x > br.x || ai->y < tl.y || ai->y > br.y
                || dce_safe_room_at(*ai))
            {
                continue;
            }
            const dungeon_feature_type f = env.grid(*ai);
            if (feat_is_door(f))
            {
                env.pgrid(*ai) |= FPROP_SAFE_ROOM;
                continue;
            }
            if (feat_is_wall(f))
                continue;
            env.pgrid(*ai) |= FPROP_SAFE_ROOM;
            if (_facility_at(*ai).empty())
                todo.push(*ai);
        }
    }

    // Its inhabitants.
    for (rectangle_iterator ri(tl, br); ri; ++ri)
    {
        monster *m = monster_at(*ri);
        if (!m || !dce_safe_room_at(*ri))
            continue;
        if (m->type == MONS_SAFE_ROOM_GUIDE)
        {
            m->props["dce_npc"] = string("guide");
            m->mname = "the guide";
            m->flags |= MF_NAME_REPLACE | MF_NAME_DEFINITE | MF_NO_REWARD;
        }
    }
}

// ---------------------------------------------------------------------------
// The guide
// ---------------------------------------------------------------------------

struct topic_def
{
    const char *id;
    const char *title;
    const char *text;
};

static const vector<topic_def> topics =
{
    { "safe", "Safe rooms",
      "This room is protected. Nothing hostile will follow you in, nothing "
      "can hurt you while you're inside, and you can't hurt anything from in "
      "here either. Nothing heals you just for walking in: use the bed, or a "
      "healer if there is one. When you leave, whatever was waiting outside "
      "is still there." },
    { "boxes", "Reward boxes",
      "The System pays in boxes. What's inside was decided when the box was "
      "awarded and won't change. Boxes only open in a safe room: evoke one, "
      "or ask me to open them all. You get everything inside. If your pack "
      "is full, the rest stays in the opened box until you make room. Boxes "
      "can't be dropped, and unopened ones die with you." },
    { "districts", "Districts and bosses",
      "Each floor is a few districts, each with its own residents and a "
      "neighborhood boss. Until that boss dies, new residents keep arriving. "
      "Kill it and the district stops filling up; whatever's left stays. Only "
      "the last district's stairwell goes down to the next floor." },
    { "crafting", "Crafting",
      "Pick up a corpse to harvest it for materials: hide, bone, chitin, "
      "spores. Scavengers will eat corpses you leave lying around. Recipes "
      "you know can be made at a workbench, and upgrade components fitted "
      "to your gear there." },
    { "companions", "Companions",
      "Animals can become companions. A hostile one has to be calmed first: "
      "a treat works once it's hurt badly enough or scared, and your "
      "Charisma and Animal Handling make that easier. A calm animal, or a "
      "friendly stray, can be bonded with another treat if it trusts you. "
      "People are different: rescued crawlers can be asked along, and some "
      "will fight for coin. How many you can lead depends on Charisma. "
      "Only a companion carrier gets an animal safely to another floor." },
    { "skills", "Skills and spells",
      "Skills grow by doing: real fights, real repairs, real conversations. "
      "Nothing you do to furniture or friends counts. A skill potion raises "
      "its named skill by one for good; lessons from a teacher help too. A "
      "tome teaches its spell for good; a spell scroll gives one casting. "
      "Enchanted gear grants its bonuses only while you wear it." },
    { "territory", "Territory and talking",
      "Not everything down here wants you dead. Clans guard their ground: "
      "they warn you, then give you a few moments to leave, pay, talk or "
      "fight. Talk to things that can understand you; the menu tells you "
      "which skill a reply uses and how likely it is to work. Lying, "
      "stealing and attacking peaceful folk are remembered, and word spreads "
      "if a witness gets home." },
    { "traps", "Traps",
      "A spike trap kit is set on the bare floor where you stand. Lure something "
      "over it. The System counts what your traps kill as your work." },
    { "challenge", "Challenges",
      "The System's pylon offers challenges. Survive a wave and you're paid. "
      "Then you can take a harder wave for a better box, or walk away with "
      "what you've earned." },
    { "guild", "The guild",
      "Race and class registration isn't open on this floor. Everything you "
      "learn and do here is on record for when it is." },
};

static const topic_def *_topic(const string &id)
{
    for (const auto &t : topics)
        if (id == t.id)
            return &t;
    return nullptr;
}

void dce_guide_topic(const string &topic)
{
    if (!_topic(topic))
        return;
    if (you.props.exists(TOPICS_TOLD)
        && you.props[TOPICS_TOLD].get_table().exists(topic))
    {
        return;
    }
    you.props[TOPICS_PENDING].get_table()[topic] = true;
}

static monster *_guide_in_view()
{
    for (monster_near_iterator mi(you.pos(), LOS_NO_TRANS); mi; ++mi)
        if (mi->type == MONS_SAFE_ROOM_GUIDE && you.can_see(**mi))
            return *mi;
    return nullptr;
}

static void _tell(const topic_def &t, bool from_guide)
{
    you.props[TOPICS_TOLD].get_table()[t.id] = true;
    if (you.props.exists(TOPICS_PENDING))
        you.props[TOPICS_PENDING].get_table().erase(t.id);
    if (from_guide)
        mprf(MSGCH_TALK, "The guide says: \"%s\"", t.text);
    else
        mprf(MSGCH_TUTORIAL, "%s: %s", t.title, t.text);
}

// The guide brings up one relevant subject at a time; no lectures.
static void _guide_volunteers()
{
    if (!you.props.exists(TOPICS_PENDING))
        return;
    CrawlHashTable &pending = you.props[TOPICS_PENDING].get_table();
    if (pending.empty() || !dce_in_safe_room() || !_guide_in_view())
        return;
    for (const auto &t : topics)
    {
        if (pending.exists(t.id))
        {
            _tell(t, true);
            return;
        }
    }
}

// ---------------------------------------------------------------------------
// Crafting: materials and recipes
// ---------------------------------------------------------------------------

struct material_def
{
    const char *id;
    const char *one;
    const char *many;
};

static const vector<material_def> materials =
{
    { "hide",   "hide",                     "hides" },
    { "bone",   "bone",                     "bones" },
    { "chitin", "piece of chitin",          "pieces of chitin" },
    { "spore",  "spore sac",                "spore sacs" },
    { "scrap",  "piece of scrap",           "pieces of scrap" },
    { "weapon_kit", "weapon upgrade component", "weapon upgrade components" },
    { "armour_kit", "armour upgrade component", "armour upgrade components" },
    { "harness", "companion harness",       "companion harnesses" },
    { "meat",   "cut of meat",              "cuts of meat" },
    { "dressing", "wound dressing",         "wound dressings" },
};

string dce_material_name(const string &id, int n)
{
    for (const auto &m : materials)
        if (id == m.id)
            return make_stringf("%d %s", n, n == 1 ? m.one : m.many);
    return make_stringf("%d %s", n, id.c_str());
}

int dce_material(const string &id)
{
    if (!you.props.exists(MATERIALS_KEY))
        return 0;
    const CrawlHashTable &h = you.props[MATERIALS_KEY].get_table();
    return h.exists(id) ? h[id].get_int() : 0;
}

void dce_add_material(const string &id, int n)
{
    CrawlHashTable &h = you.props[MATERIALS_KEY].get_table();
    const int now = max(0, (h.exists(id) ? h[id].get_int() : 0) + n);
    h[id] = now;
    if (n > 0)
        dce_guide_topic("crafting");
}

struct recipe_def
{
    const char *id;
    const char *name;
    const char *what;
    vector<pair<const char *, int>> cost;
};

static const vector<recipe_def> recipes =
{
    { "healing_draught", "healing draught",
      "a potion of heal wounds", { { "hide", 1 }, { "spore", 1 } } },
    { "antidote", "antidote",
      "a potion of curing", { { "spore", 2 } } },
    { "spike_trap", "spike trap",
      "a spike trap kit", { { "scrap", 2 }, { "bone", 1 } } },
    { "treats", "bonding treats",
      "two bonding treats", { { "bone", 1 }, { "hide", 1 } } },
    { "carrier", "companion carrier",
      "a companion carrier", { { "scrap", 3 }, { "hide", 2 } } },
    { "whetstone", "weapon upgrade",
      "a weapon upgrade component", { { "bone", 2 }, { "scrap", 1 } } },
    { "armour_patch", "armour upgrade",
      "an armour upgrade component", { { "hide", 2 }, { "chitin", 1 } } },
    { "harness", "companion harness",
      "a companion harness", { { "hide", 2 }, { "scrap", 2 } } },
    // Engineering workshop (sappers): a charge that bursts when triggered.
    { "blast_charge", "blast charge",
      "a blast charge (a trap that explodes)", { { "scrap", 2 }, { "spore", 1 } } },
};

static const recipe_def *_recipe(const string &id)
{
    for (const auto &r : recipes)
        if (id == r.id)
            return &r;
    return nullptr;
}

string dce_recipe_name(const string &id)
{
    const recipe_def *r = _recipe(id);
    return r ? r->name : id;
}

/// What a recipe makes and takes, for a reader of written notes.
string dce_recipe_summary(const string &id)
{
    const recipe_def *r = _recipe(id);
    if (!r)
        return "";
    vector<string> parts;
    for (const auto &c : r->cost)
        parts.push_back(dce_material_name(c.first, c.second));
    return make_stringf("%s, from %s", r->what,
                        comma_separated_line(parts.begin(), parts.end()).c_str());
}

bool dce_knows_recipe(const string &id)
{
    return you.props.exists(RECIPES_KEY)
           && you.props[RECIPES_KEY].get_table().exists(id);
}

bool dce_learn_recipe(const string &id, bool quiet)
{
    const recipe_def *r = _recipe(id);
    if (!r || dce_knows_recipe(id))
        return false;
    you.props[RECIPES_KEY].get_table()[id] = you.num_turns;
    if (!quiet)
        mprf(MSGCH_INTRINSIC_GAIN, "You learn to make %s (%s).", r->what,
             r->name);
    dce_guide_topic("crafting");
    return true;
}

static string _cost_string(const recipe_def &r)
{
    vector<string> parts;
    for (const auto &c : r.cost)
        parts.push_back(dce_material_name(c.first, c.second));
    return comma_separated_line(parts.begin(), parts.end());
}

static bool _can_afford(const recipe_def &r)
{
    for (const auto &c : r.cost)
        if (dce_material(c.first) < c.second)
            return false;
    return true;
}

static void _deliver(item_def item)
{
    item.flags |= ISFLAG_IDENTIFIED;
    mprf("You make %s.", item.name(DESC_A).c_str());
    if (!move_item_to_inv(item))
        copy_item_to_grid(item, you.pos());
}

static item_def _simple_item(object_class_type cls, int sub, int qty)
{
    item_def it;
    it.base_type = cls;
    it.sub_type = sub;
    it.quantity = qty;
    it.flags |= ISFLAG_IDENTIFIED;
    it.rnd = 1 + random2(255); // appearance seed; saves reject 0
    item_colour(it);
    return it;
}

static bool _craft(const recipe_def &r)
{
    if (!_can_afford(r))
    {
        mprf("You need %s.", _cost_string(r).c_str());
        return false;
    }
    for (const auto &c : r.cost)
        dce_add_material(c.first, -c.second);

    const string id = r.id;
    if (id == "healing_draught")
        _deliver(_simple_item(OBJ_POTIONS, POT_HEAL_WOUNDS, 1));
    else if (id == "antidote")
        _deliver(_simple_item(OBJ_POTIONS, POT_CURING, 1));
    else if (id == "spike_trap")
        _deliver(dce_make_trap_kit(1));
    else if (id == "blast_charge")
    {
        item_def kit = dce_make_trap_kit(1);
        kit.props["dce_trap_blast"] = true;
        kit.props["dce_name"] = "blast charge";
        kit.props["dce_stack_key"] = "blast";
        _deliver(kit);
    }
    else if (id == "treats")
        _deliver(dce_make_treat(2));
    else if (id == "carrier")
        _deliver(dce_make_carrier());
    else if (id == "whetstone")
    {
        dce_add_material("weapon_kit", 1);
        mpr("You make a weapon upgrade component.");
    }
    else if (id == "armour_patch")
    {
        dce_add_material("armour_kit", 1);
        mpr("You make an armour upgrade component.");
    }
    else if (id == "harness")
    {
        dce_add_material("harness", 1);
        mpr("You make a companion harness.");
    }
    const int crafted = you.props["dce_crafted"].get_int() + 1;
    you.props["dce_crafted"] = crafted;
    dsys_award("first_craft");
    if (crafted >= 5)
        dsys_award("artisan");
    return true;
}

static bool _upgrade_weapon()
{
    item_def *w = you.weapon();
    if (!w || !is_weapon(*w))
    {
        mpr("Wield the weapon you want to upgrade.");
        return false;
    }
    if (is_artefact(*w) || w->plus >= MAX_WPN_ENCHANT)
    {
        mprf("%s can't be improved any further here.",
             w->name(DESC_YOUR).c_str());
        return false;
    }
    dce_add_material("weapon_kit", -1);
    w->plus++;
    mprf("You fit the component. %s is now %+d.",
         uppercase_first(w->name(DESC_YOUR, false, false, false)).c_str(),
         w->plus);
    you.wield_change = true;
    if (w->plus >= 5)
        dsys_award("master_upgrade");
    return true;
}

static bool _upgrade_armour()
{
    item_def *a = you.body_armour();
    if (!a)
        a = you.shield();
    if (!a)
    {
        mpr("Wear the armour you want to upgrade.");
        return false;
    }
    if (is_artefact(*a) || a->plus >= armour_max_enchant(*a))
    {
        mprf("%s can't be improved any further here.",
             a->name(DESC_YOUR).c_str());
        return false;
    }
    dce_add_material("armour_kit", -1);
    a->plus++;
    mprf("You fit the component. %s is now %+d.",
         uppercase_first(a->name(DESC_YOUR, false, false, false)).c_str(),
         a->plus);
    you.redraw_armour_class = true;
    if (a->plus >= 5)
        dsys_award("master_upgrade");
    return true;
}

static bool _workbench()
{
    dce_guide_topic("crafting");
    bool did = false;
    while (true)
    {
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry("Workbench", MEL_TITLE));
        string have;
        for (const auto &m : materials)
            if (dce_material(m.id))
                have += (have.empty() ? "" : ", ") + dce_material_name(m.id, dce_material(m.id));
        menu.add_entry(new MenuEntry("Materials: " + (have.empty() ? string("none") : have),
                                     MEL_SUBTITLE));
        int key = 'a';
        vector<string> actions;
        for (const auto &r : recipes)
        {
            if (!dce_knows_recipe(r.id))
                continue;
            const bool ok = _can_afford(r);
            MenuEntry *me = new MenuEntry(
                make_stringf("%sMake %s (%s)%s", ok ? "" : "<darkgrey>",
                             r.what, _cost_string(r).c_str(),
                             ok ? "" : "</darkgrey>"), MEL_ITEM, 1, key++);
            actions.push_back(string("craft:") + r.id);
            menu.add_entry(me);
        }
        if (dce_use_based_skills() && dce_material("meat"))
        {
            menu.add_entry(new MenuEntry(make_stringf("Cook a ration on the hot "
                "plate (1 cut of meat): restores 3 health and +%d%% "
                "regeneration for 100 turns", 10 + 2 * dce_pskill("cooking")),
                MEL_ITEM, 1, key++));
            actions.push_back("cook");
        }
        if (dce_material("weapon_kit"))
        {
            menu.add_entry(new MenuEntry("Fit a weapon upgrade component to "
                                         "your wielded weapon", MEL_ITEM, 1, key++));
            actions.push_back("weapon");
        }
        if (dce_material("armour_kit"))
        {
            menu.add_entry(new MenuEntry("Fit an armour upgrade component to "
                                         "your armour", MEL_ITEM, 1, key++));
            actions.push_back("armour");
        }
        if (dce_material("harness"))
        {
            menu.add_entry(new MenuEntry("Fit a harness to a companion in "
                                         "this room", MEL_ITEM, 1, key++));
            actions.push_back("harness");
        }
        if (actions.empty())
        {
            mpr(dce_material("hide") + dce_material("bone")
                + dce_material("scrap") + dce_material("spore")
                + dce_material("chitin")
                ? "You don't know any recipes yet."
                : "You have nothing to work with. Harvest corpses for materials.");
            return did;
        }
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
            return did;
        const int idx = sel[0]->hotkeys[0] - 'a';
        if (idx < 0 || idx >= (int)actions.size())
            return did;
        const string act = actions[idx];
        if (starts_with(act, "craft:"))
            did |= _craft(*_recipe(act.substr(6)));
        else if (act == "weapon")
            did |= _upgrade_weapon();
        else if (act == "armour")
            did |= _upgrade_armour();
        else if (act == "harness")
            did |= dce_apply_harness();
        else if (act == "cook")
        {
            dce_add_material("meat", -1);
            dce_add_practice("cooking", 4);
            dce_give_supply("ration", 1);
            mpr("You sear the meat and wrap it up. One cooked ration.");
            did = true;
        }
    }
}

/// Biological processing (Harvesting, DEX) of a corpse, with the crawler's
/// salvage of a person's gear (Salvaging, INT). Each source is processed
/// once; each rank adds 5% to the chance of one more of a material.
bool dce_harvest_corpse(item_def &corpse)
{
    if (corpse.base_type != OBJ_CORPSES)
        return false;
    const monster_type mt = corpse.mon_type;
    vector<pair<string, int>> bio, mech;
    const mon_holy_type holi = mons_class_holiness(mt);
    const int size = max(1, (int)mons_class_body_size(mt) - 1);
    if (corpse.sub_type == CORPSE_SKELETON)
        bio.emplace_back("bone", 1);
    else if (holi & MH_PLANT)
        bio.emplace_back("spore", size);
    else if (mons_class_flag(mt, M_NO_SKELETON) || mons_genus(mt) == MONS_KILLER_BEE
             || mons_genus(mt) == MONS_SCORPION || mons_genus(mt) == MONS_SPIDER
             || mons_genus(mt) == MONS_BOMBARDIER_BEETLE)
    {
        bio.emplace_back("chitin", size);
    }
    else if (mons_class_intel(mt) >= I_HUMAN)
    {
        bio.emplace_back("bone", 1);
        mech.emplace_back("scrap", 1);
    }
    else
    {
        bio.emplace_back("hide", size);
        bio.emplace_back("bone", 1);
        // Animals worth eating: natural, not poisonous, not rotten.
        if ((holi & MH_NATURAL) && !(holi & MH_UNDEAD)
            && mons_class_intel(mt) <= I_ANIMAL
            && !mons_class_flag(mt, M_NO_SKELETON))
        {
            bio.emplace_back("meat", 1);
        }
    }

    vector<string> desc;
    auto take = [&](vector<pair<string, int>> &got, const char *skill)
    {
        if (got.empty())
            return;
        const int rank = dce_use_based_skills() ? dce_pskill(skill) : 0;
        if (rank && x_chance_in_y(5 * rank, 100))
            got[random2(got.size())].second++;
        for (const auto &g : got)
        {
            dce_add_material(g.first, g.second);
            desc.push_back(dce_material_name(g.first, g.second));
        }
        if (dce_use_based_skills())
            dce_add_practice(skill, 4);
    };
    take(bio, "harvesting");
    take(mech, "salvaging");
    mprf("You %s %s from %s.", mech.empty() ? "harvest" : "harvest and salvage",
         comma_separated_line(desc.begin(), desc.end()).c_str(),
         corpse.name(DESC_THE).c_str());
    destroy_item(corpse.index());
    you.turn_is_over = true;
    you.time_taken = you.time_taken * 2;
    return true;
}

vector<pair<string, string>> dce_crafting_summary()
{
    vector<pair<string, string>> out;
    string have;
    for (const auto &m : materials)
        if (dce_material(m.id))
            have += (have.empty() ? "" : ", ") + dce_material_name(m.id, dce_material(m.id));
    out.emplace_back("Materials", have.empty() ? "none" : have);
    string known;
    for (const auto &r : recipes)
        if (dce_knows_recipe(r.id))
            known += (known.empty() ? "" : ", ") + string(r.name);
    out.emplace_back("Recipes", known.empty() ? "none" : known);
    return out;
}

// ---------------------------------------------------------------------------
// Beds and healers
// ---------------------------------------------------------------------------

static bool _use_bed()
{
    if (you.hp == you.hp_max && you.magic_points == you.max_magic_points)
    {
        mpr("You're not tired.");
        return false;
    }
    if (!yesno("Sleep here? About a hundred turns will pass outside.", true, 'n'))
    {
        canned_msg(MSG_OK);
        return false;
    }
    mpr("You lie down and sleep.");
    you.time_taken = 100 * BASELINE_DELAY;
    you.turn_is_over = true;
    inc_hp(you.hp_max);
    inc_mp(you.max_magic_points);
    mpr("You wake up rested.");
    return true;
}

static bool _use_healer()
{
    const int floor = max(1, dce_floor_here());
    const int missing = you.hp_max - you.hp;
    const bool ailing = you.duration[DUR_POISONING] || you.duration[DUR_CONF]
                        || you.duration[DUR_SICKNESS];
    if (!missing && !ailing)
    {
        mpr("The healing station finds nothing to treat.");
        return false;
    }
    const int price = max(5, missing * floor / 2 + (ailing ? 10 * floor : 0));
    if (you.gold < price)
    {
        mprf("Treatment costs %d gold. You have %d.", price, you.gold);
        return false;
    }
    if (!yesno(make_stringf("Pay %d gold for treatment?", price).c_str(),
               true, 'n'))
    {
        canned_msg(MSG_OK);
        return false;
    }
    you.del_gold(price);
    inc_hp(you.hp_max);
    you.duration[DUR_POISONING] = 0;
    you.duration[DUR_CONF] = 0;
    you.duration[DUR_SICKNESS] = 0;
    mprf("You are patched up for %d gold.", price);
    you.turn_is_over = true;
    you.time_taken = 5 * BASELINE_DELAY;
    return true;
}

// ---------------------------------------------------------------------------
// The guild: earned race and class
// ---------------------------------------------------------------------------

static int _choose(const string &title, const vector<string> &opts,
                   const vector<string> &help)
{
    Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
    menu.set_title(new MenuEntry(title, MEL_TITLE));
    int key = 'a';
    for (size_t i = 0; i < opts.size(); ++i)
    {
        string text = opts[i];
        if (i < help.size() && !help[i].empty())
            text += " <darkgrey>- " + help[i] + "</darkgrey>";
        menu.add_entry(new MenuEntry(text, MEL_ITEM, 1,
                                     key <= 'z' ? key : key - 'z' + 'A' - 1));
        ++key;
    }
    vector<MenuEntry *> sel = menu.show();
    if (sel.empty())
        return -1;
    const int k = sel[0]->hotkeys[0];
    return k >= 'a' && k <= 'z' ? k - 'a' : k - 'A' + 26;
}

static bool _use_guild()
{
    dce_guide_topic("guild");
    if (dce_floor_here() < 3 && dce_class().empty())
    {
        mpr("The registrar won't see you until you've reached Floor 3.");
        return false;
    }
    return dce_guild_register();
}

// ---------------------------------------------------------------------------
// Talking to the guide
// ---------------------------------------------------------------------------

static bool _talk_to_guide(monster &guide)
{
    if (!you.props.exists(MET_GUIDE_KEY))
    {
        you.props[MET_GUIDE_KEY] = you.num_turns;
        mprf(MSGCH_TALK, "The guide says: \"Another one. Welcome to a safe "
             "room. Ask me anything; I'm paid either way.\"");
        dce_guide_topic("safe");
        if (dce_learn_recipe("healing_draught", true))
        {
            mprf(MSGCH_TALK, "The guide says: \"First lesson's free: hide and "
                 "a spore sac make a healing draught. Use the workbench.\"");
            mprf(MSGCH_INTRINSIC_GAIN, "You learn to make a potion of heal "
                 "wounds (healing draught).");
        }
    }
    bool did = false;
    while (true)
    {
        Menu menu(MF_SINGLESELECT | MF_ALLOW_FORMATTING);
        menu.set_title(new MenuEntry("The guide", MEL_TITLE));
        int key = 'a';
        vector<string> actions;
        const int boxes = dsys_unopened_box_count();
        if (boxes)
        {
            menu.add_entry(new MenuEntry(make_stringf("Open all my reward boxes (%d)",
                                                      boxes), MEL_ITEM, 1, key++));
            actions.push_back("boxes");
        }
        static const char *lesson_skills[] = { "medicine", "trap_handling",
                                               "cooking", "conversation" };
        if (dce_use_based_skills())
        {
            for (const char *sk : lesson_skills)
            {
                const string teacher = make_stringf("guide:%d", (int)guide.mid);
                if (dce_lessons_taken(teacher, sk) >= 2)
                    continue;
                menu.add_entry(new MenuEntry(make_stringf(
                    "Take a lesson in %s <darkgrey>(10 gold, ten turns; %d of 2 "
                    "taken)</darkgrey>", dce_pskill_name(sk).c_str(),
                    dce_lessons_taken(teacher, sk)), MEL_ITEM, 1, key++));
                actions.push_back(string("lesson:") + sk);
            }
        }
        for (const auto &t : topics)
        {
            const bool told = you.props.exists(TOPICS_TOLD)
                && you.props[TOPICS_TOLD].get_table().exists(t.id);
            menu.add_entry(new MenuEntry(make_stringf("Ask about: %s%s", t.title,
                                                      told ? "" : " <yellow>(new)</yellow>"),
                                         MEL_ITEM, 1, key++));
            actions.push_back(t.id);
        }
        vector<MenuEntry *> sel = menu.show();
        if (sel.empty())
            return did;
        const int idx = sel[0]->hotkeys[0] - 'a';
        if (idx < 0 || idx >= (int)actions.size())
            return did;
        if (starts_with(actions[idx], "lesson:"))
        {
            const string sk = actions[idx].substr(7);
            if (you.gold < 10)
            {
                mpr("The guide says: \"Lessons cost ten gold. I'm paid either "
                    "way, but not by you, apparently.\"");
                continue;
            }
            you.del_gold(10);
            const int got = dce_take_lesson(make_stringf("guide:%d", (int)guide.mid), sk);
            mprf(MSGCH_TALK, "The guide walks you through the basics of %s. "
                 "(%d practice)", lowercase_string(dce_pskill_name(sk)).c_str(), got);
            you.turn_is_over = true;
            you.time_taken = 10 * BASELINE_DELAY;
            return true;
        }
        if (actions[idx] == "boxes")
        {
            if (dsys_open_all_boxes())
                did = true;
            return did;
        }
        if (const topic_def *t = _topic(actions[idx]))
            _tell(*t, true);
    }
}

// ---------------------------------------------------------------------------
// Bumping into things
// ---------------------------------------------------------------------------

bool dce_bump_interact(const coord_def &target)
{
    if (!in_bounds(target) || you.confused())
        return false;

    if (monster *m = monster_at(target))
    {
        if (m->type == MONS_SAFE_ROOM_GUIDE && you.can_see(*m))
        {
            _talk_to_guide(*m);
            return true;
        }
        return false;
    }

    const string fac = _facility_at(target);
    if (fac.empty() || !feat_is_solid(env.grid(target)))
        return false;
    if (fac == "bed")
        _use_bed();
    else if (fac == "workbench")
    {
        if (_workbench())
        {
            you.turn_is_over = true;
            you.time_taken = 3 * BASELINE_DELAY;
        }
    }
    else if (fac == "healer")
        _use_healer();
    else if (fac == "guild")
        _use_guild();
    else if (fac == "pylon")
        dsys_arena_interact();
    else
        return false;
    return true;
}

// ---------------------------------------------------------------------------
// Per turn
// ---------------------------------------------------------------------------

void dce_safe_room_turn()
{
    const bool inside = dce_in_safe_room();
    const bool was = you.props.exists(LAST_SAFE_KEY);
    if (inside && !was)
    {
        you.props[LAST_SAFE_KEY] = true;
        mprf(MSGCH_GOD, "<cyan>You are in a safe room.</cyan>");
        dsys_award("safe_room");
        dce_guide_topic("safe");
        if (dsys_unopened_box_count())
        {
            // Stop exploring or travelling here: this is where boxes open.
            stop_running();
            dce_guide_topic("boxes");
            mprf(MSGCH_PROMPT, "You can open your reward boxes here.");
        }
    }
    else if (!inside && was)
    {
        you.props.erase(LAST_SAFE_KEY);
        mpr("You step out of the safe room.");
    }
    if (inside)
        _guide_volunteers();
}
