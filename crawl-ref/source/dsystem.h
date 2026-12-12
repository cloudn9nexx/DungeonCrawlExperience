/**
 * @file
 * @brief The System and the crawler dungeon: districts and major floors, safe
 *        rooms, reward boxes, advancement items, companions, crafting, traps,
 *        and the System's responses to what crawlers actually do.
 *
 * Implementation is split by subject: dsystem.cc (events, achievements,
 * attribution, arena challenges), dce-district.cc (floors, districts,
 * bosses, replenishment, scavengers), dce-reward.cc (reward boxes),
 * dce-saferoom.cc (safe rooms, facilities, guide, crafting, guild),
 * dce-advance.cc (skill potions, spell scrolls, tomes, equipment-granted
 * skills and spells, spike traps) and dce-companion.cc (companions).
**/

#pragma once

#include <string>
#include <vector>

#include "item-def.h"
#include "killer-type.h"
#include "dungeon-feature-type.h"
#include "level-id.h"
#include "monster-type.h"
#include "object-class-type.h"
#include "skill-type.h"
#include "spell-type.h"

using std::string;
using std::vector;
using std::pair;

class monster;
class actor;
struct tile_flavour;
class map_def;
struct trap_def;

// ---------------------------------------------------------------------------
// Reward boxes (dce-reward.cc)
// ---------------------------------------------------------------------------

/// Quality grade, independent of category (stored in item.plus).
enum box_grade
{
    BOX_BRONZE,
    BOX_SILVER,
    BOX_GOLD,
    BOX_PLATINUM,
    BOX_LEGENDARY,
    BOX_CELESTIAL,
    NUM_BOX_GRADES,
};

const char *dsys_box_tier_name(int grade);
/// "Bronze Adventurer Box", "opened Gold Boss Box (2 waiting)".
string dsys_box_name(const item_def &box);
string dsys_box_description(const item_def &box);
/// Make a box whose entire contents are generated now and stay fixed.
item_def dsys_make_box_item(int grade, const string &category,
                            const string &reason);
/// Award a box: into the pack, or held by the System until there is room.
void dsys_give_box(int grade, const string &category, const string &reason);
/// Evoking a box: open (safe rooms only) or collect unclaimed contents.
/// Returns true if time passed.
bool dsys_open_box(item_def &box);
/// Open every unopened box in the pack (safe rooms only).
int dsys_open_all_boxes();
int dsys_unopened_box_count();
bool dsys_box_is_bound(const item_def &item);
/// Why a box can't be dropped, or "" if it can.
string dsys_cannot_drop_reason(const item_def &item);
void dsys_deliver_held_boxes();
void dsys_terminal_death();
bool dsys_item_from_box(const item_def &item);

// ---------------------------------------------------------------------------
// Districts and major floors (dce-district.cc)
// ---------------------------------------------------------------------------

/// Major floor number for a level (1-based), or 0 if not a district level.
int dce_floor_of(const level_id &lid);
int dce_floor_here();
int dce_band_cap();
bool dce_district_level(const level_id &lid);
bool dce_in_district();
/// District id/name of a level ("" if none).
string dce_district_id(const level_id &lid);
string dce_district_name(const level_id &lid);
/// Status-line place: "Floor 1 · Goblin Warrens".
string dce_place_label(bool terse);
string dce_stair_description(dungeon_feature_type feat);
/// True for the stairwell that leads down to the next major floor.
bool dce_is_floor_descent(const level_id &from, dungeon_feature_type feat);
/// Level generation hooks (dungeon.cc).
monster_type dce_district_pick(const level_id &place, monster_type kind);
const map_def *dce_district_layout();
bool dce_district_rejects_primary(const map_def *vault);
void dce_district_place_vaults();
void dce_district_dress();
void dce_district_populate();
bool dce_district_flavour(tile_flavour &flv);
void dce_district_turn();
void dce_district_arrived();
bool dce_district_cleared(const level_id &lid);
/// A scavenger looks for abandoned corpses; true if it acted.
bool dce_scavenger_act(monster &mons);
bool dce_is_scavenger(const monster &mons);
/// Boss rank names and the reward grade for each.
int dce_boss_rank(const monster &mons);
const char *dce_boss_rank_name(int rank);
void dce_boss_died(monster &mons);
void dce_boss_noticed(monster &mons);
/// Lines for the hero panel: floor, district, boss, cleared state.
vector<pair<string, string>> dce_district_summary();

// ---------------------------------------------------------------------------
// Safe rooms, facilities, guide, crafting, guild (dce-saferoom.cc)
// ---------------------------------------------------------------------------

bool dce_safe_room_at(const coord_def &p);
bool dce_in_safe_room();
/// Mark a placed safe room vault's interior and door as protected.
void dce_mark_safe_room(const coord_def &tl, const coord_def &br);
/// Bump interactions with facilities and inhabitants; true if handled.
bool dce_bump_interact(const coord_def &target);
void dce_safe_room_turn();
/// Guide explains a mechanic when it first becomes relevant.
void dce_guide_topic(const string &topic);
/// Crafting knowledge and materials.
bool dce_knows_recipe(const string &id);
bool dce_learn_recipe(const string &id, bool quiet = false);
string dce_recipe_name(const string &id);
void dce_add_material(const string &id, int n);
int dce_material(const string &id);
string dce_material_name(const string &id, int n = 1);
/// Harvesting a corpse for materials (picking it up).
bool dce_harvest_corpse(item_def &corpse);
vector<pair<string, string>> dce_crafting_summary();

// ---------------------------------------------------------------------------
// Advancement items (dce-advance.cc)
// ---------------------------------------------------------------------------

item_def dce_make_skill_potion(skill_type sk, int levels = 1);
item_def dce_make_spell_scroll(spell_type spell, int qty = 1);
item_def dce_make_tome(spell_type spell);
/// Item with a permanent +N skill bonus while equipped.
void dce_set_item_skill_bonus(item_def &item, skill_type sk, int amount);
void dce_set_item_granted_spell(item_def &item, spell_type spell);
string dce_item_name_extra(const item_def &item, const string &what);
string dce_item_description(const item_def &item);
void dce_quaff_skill_potion(const item_def &potion);
bool dce_read_spell_scroll(const item_def &scroll);
/// Skill bonus from equipped items (levels * scale).
int dce_equipment_skill_bonus(skill_type sk, int scale);
void dce_equipment_changed();
void dce_tome_read(const item_def &book);
/// Spike traps set by the crawler.
bool dce_set_trap(item_def &kit);
bool dce_player_trap(const coord_def &p);
void dce_trap_triggered(trap_def &trap, actor &triggerer);
item_def dce_make_trap_kit(int qty);
/// Uses of a kit or treat bag picked up join one already carried.
bool dce_merge_into_pack(const item_def &item, bool quiet);
int dce_item_uses(const item_def &item);

// ---------------------------------------------------------------------------
// Companions (dce-companion.cc)
// ---------------------------------------------------------------------------

bool dce_use_treat(item_def &treat);
bool dce_use_carrier(item_def &carrier);
bool dce_is_companion(const monster &mons);
bool dce_companion_candidate(const monster &mons);
void dce_companion_kill(monster &pet, monster &victim);
void dce_companion_turn();
string dce_companion_description(const monster &mons);
bool dce_companion_may_follow(const monster &mons);
bool dce_apply_harness();
int dce_companion_ac_bonus(const monster &mons);
item_def dce_make_treat(int qty);
item_def dce_make_carrier();

// ---------------------------------------------------------------------------
// The System: events, attribution, achievements (dsystem.cc)
// ---------------------------------------------------------------------------

/// What the crawler is doing right now, for attributing kills
/// ("melee", "unarmed", "ranged", "magic", "device").
void dsys_note_action(const string &how);
/// Record what is about to hurt a monster on the crawler's behalf
/// ("trap", "environment", "knockback", "cloud", "companion").
void dsys_note_cause(monster &mons, const string &cause);
/// Early in monster_die: deaths the crawler deliberately caused count as theirs.
void dsys_attribute_killer(monster &mons, killer_type &killer);
void dsys_monster_died(monster &mons, killer_type killer, int killer_index,
                       bool pet_kill, bool gives_xp);
void dsys_new_level_arrived();
void dsys_milestone(const string &type, const string &milestone);
void dsys_done_exploring();
void dsys_used_unknown(object_class_type cls);
void dsys_bought_item();
void dsys_mutated();
void dsys_player_attacked(monster &mons);
void dsys_knocked_back(const actor &victim);
void dsys_turn_update();
void dsys_check_arrival();
/// Public award hook for other modules. Returns true if newly claimed.
bool dsys_award(const string &id, const string &instance = "");
void dsys_say(const string &line);
/// Arena challenges (bump the challenge pylon).
bool dsys_arena_interact();

// --- display ---
void dsys_greet();
string dsys_achievement_summary();
vector<pair<string, string>> dsys_achievement_list();
int dsys_achievement_count();
