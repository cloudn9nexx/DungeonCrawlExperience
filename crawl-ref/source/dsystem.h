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

#include <set>
#include <string>
#include <vector>

#include "item-def.h"
#include "killer-type.h"
#include "beam-type.h"
#include "coord-def.h"
#include "dungeon-feature-type.h"
#include "level-id.h"
#include "monster-type.h"
#include "object-class-type.h"
#include "skill-type.h"
#include "spell-type.h"
#include "ability-type.h"
#include "spl-cast.h"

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

// The world (dce-world.cc): floors as networks of district maps.
enum world_map_flag
{
    WMAP_BOSS     = 1 << 0, // the district's neighborhood boss holds this map
    WMAP_OPTIONAL = 1 << 1, // a dead-end side location
    WMAP_ENTRY    = 1 << 2, // a landing point (the start, or below a stairwell)
    WMAP_BOROUGH  = 1 << 3, // borough boss territory (guards a stairwell)
    WMAP_CITY     = 1 << 4, // city boss territory
    WMAP_PROVINCE = 1 << 5, // province boss territory
    WMAP_PIT      = 1 << 6, // the System's challenge pit
    WMAP_GUILD    = 1 << 7, // the guild registrar's hall
    WMAP_DEPTHS   = 1 << 8, // the way on from the bottom floor
};
enum world_link_kind
{
    LINK_TUNNEL, LINK_ROAD, LINK_WATERWAY, LINK_CRAWLWAY, LINK_STREET,
    LINK_DESCENT,
    LINK_LANDING, // (only from dce_passage_kind: where a stairwell landed you)
};
enum district_terrain { TERRAIN_CAVE, TERRAIN_BUILT, TERRAIN_WET, TERRAIN_BURROW };
bool dce_world_game();
void dce_world_create();
int dce_world_floors();
int dce_world_map_count();
int dce_world_map(const level_id &lid);
level_id dce_map_level(int m);
int dce_map_floor(int m);
string dce_map_district(int m);
string dce_map_district_key(int m);
int dce_map_flags(int m);
int dce_map_tier(int m);
int dce_link_count();
void dce_link_ends(int l, int &a, int &b, int &kind);
bool dce_link_known(const string &key);
/// Generation difficulty: a world map's floor and tier as a Dungeon depth.
int dce_world_equiv_depth(const level_id &lid);
level_id dce_gen_place(const level_id &lid);
struct dce_raw_place_guard
{
    dce_raw_place_guard();
    ~dce_raw_place_guard();
    bool old;
};
void dce_world_place_links();
bool dce_passage_at(const coord_def &p);
string dce_world_links_here();
string dce_arrival_report(bool verbose = false);
bool dce_world_near_arrival(const coord_def &p);
void dce_world_shape_arrival();
bool dce_descent_at(const coord_def &p);
bool dce_descent_sealed(const coord_def &p);
int dce_passage_kind(const coord_def &p);
level_id dce_passage_destination(const coord_def &p, bool for_real);
bool dce_arrival_pos(coord_def &pos);
string dce_passage_description(const coord_def &p);
void dce_world_arrived();
void dce_world_note_seen();
vector<pair<string, string>> dce_world_here_lines();
// District metadata for the world generator (dce-district.cc).
vector<string> dce_districts_for_floor(int floor);
int dce_district_terrain(const string &id);
string dce_district_display_name(const string &id);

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
string dce_stair_description(const coord_def &pos);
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
bool dce_district_key_cleared(const string &key);
/// A scavenger looks for abandoned corpses; true if it acted.
bool dce_scavenger_act(monster &mons);
bool dce_is_scavenger(const monster &mons);

// Floor 1 creature profiles and specials (dce-creature.cc).
struct mon_attack_def;
void dce_creature_profile(monster &m, const level_id &place, bool summoned);
bool dce_creature_profiled(const monster &m);
bool dce_creature_base_ac(const monster &m, int &ac);
bool dce_creature_base_ev(const monster &m, int &ev);
bool dce_creature_base_wl(const monster &m, int &wl);
int dce_creature_damage(const monster &m);
void dce_creature_attack(const monster &m, int attk_number, mon_attack_def &attk);
bool dce_creature_act(monster &m);
void dce_creature_turn();
bool dce_weapon_profile(int sub_type, int prop_type, int &out);
void dce_creature_died(const monster &m);
vector<pair<string, string>> dce_creature_lines(const monster &m);
vector<coord_def> dce_creature_telegraphs();
/// Boss rank names and the reward grade for each.
int dce_boss_rank(const monster &mons);
const char *dce_boss_rank_name(int rank);
void dce_boss_died(monster &mons);
/// Encounter damage rules (a mechanical boss's plating, lightning).
int dce_boss_adjust_damage(monster &mons, int amount, beam_type flavour);
/// The floor's major bosses, once a city boss's map has been taken.
vector<pair<string, string>> dce_boss_map_lines(int floor);
void dce_boss_noticed(monster &mons);
/// Lines for the hero panel: floor, district, boss, cleared state.
vector<pair<string, string>> dce_district_summary();

// ---------------------------------------------------------------------------
// The crawler: attributes, prior life, guild race and class (dce-crawler.cc)
// ---------------------------------------------------------------------------

enum dce_attribute { DCE_STR, DCE_DEX, DCE_CON, DCE_INT, DCE_CHA, NUM_DCE_ATTRS };
bool dce_attributes_active();
int dce_con();
int dce_cha();
int dce_hp_bonus();
int dce_regen_percent();
int dce_poison_amount(int amount);
int dce_ranged_speed_percent();
int dce_price_percent(bool buying);
int dce_companion_allowance();
int dce_calm_threshold();
int dce_ac_percent();
int dce_class_apt_bonus(skill_type sk);
bool dce_choose_occupation();
void dce_apply_occupation();
string dce_occupation_name();
int dce_attribute_points();
bool dce_allocation_unlocked();
void dce_unlock_allocation(const string &why);
void dce_level_gained();
bool dce_can_allocate();
bool dce_allocate_attributes();
vector<pair<string, string>> dce_attribute_lines();
void dce_note_kill(const string &method, const monster &mons);
void dce_note_trade(int gold, bool market);
string dce_class();
bool dce_guild_register();
void dce_crawler_turn();
bool dce_try_dismantle(const coord_def &p);
struct shop_struct;
int dce_shop_counter(shop_struct &shop);
int dce_sale_price(const item_def &item);
int dce_haggle_percent(const coord_def &shop_pos);
vector<pair<string, string>> dce_contract_lines();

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
string dce_recipe_summary(const string &id);
/// Written notes that teach a recipe when read (a supply item).
item_def dce_make_recipe_notes(const string &id);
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
// Survivor magic (dce-advance.cc): known spells, mana-gated learning,
// loaned spells with cooldowns, per-spell mastery.
bool dce_survivor_magic();
int dce_spell_mana_needed(spell_type sp);
string dce_spell_learn_block(spell_type sp);
string dce_spell_requirements_text(spell_type sp);
// DCE's spell catalogue: the spells ordinary generation can produce.
bool dce_spell_in_catalogue(spell_type sp);
spell_type dce_pick_catalogue_spell(const vector<int> &weights,
                                    const set<spell_type> &exclude = {});
spell_type dce_pick_box_spell(int grade, const set<spell_type> &exclude = {});
spell_type dce_pick_basic_spell(const set<spell_type> &exclude = {});
void dce_vet_book(item_def &item);
/// A merchant's posted base price for a stocked item (gold), before
/// Charisma and bargaining.
#define LIST_PRICE_KEY "dce_list_price"
void dce_stock_knowledge_shop(shop_struct &shop);
void dce_spellbook_read(const vector<spell_type> &spells);
bool dce_spell_is_loaned(spell_type sp);
int dce_spell_cooldown_left(spell_type sp);
bool dce_spell_ready(spell_type sp);
void dce_spell_cast(spell_type sp);
int dce_spell_power(spell_type sp, int power);
int dce_spell_mana(spell_type sp, int cost);
int dce_spell_range_bonus(spell_type sp);
string dce_spell_mastery_text(spell_type sp);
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

// ---------------------------------------------------------------------------
// Crawler skills (dce-skills.cc)
// ---------------------------------------------------------------------------
// Skill keys: native skill names ("Unarmed Combat") or crawler skill ids
// ("medicine"); spell proficiency uses "spell:<title>".
const vector<string> &dce_pskill_ids();
bool dce_is_pskill(const string &id);
string dce_pskill_name(const string &id);
string dce_pskill_use(const string &id);
int dce_pskill_attr(const string &id);
int dce_pskill_rank(const string &id);         // permanent
int dce_pskill_bonus(const string &id);        // worn equipment
int dce_pskill(const string &id);              // effective, capped
void dce_set_item_pskill_bonus(item_def &item, const string &id, int n);
void dce_pskill_set(const string &key, int rank);
int dce_skill_need(int rank);                  // 12 + 8R + 2R^2
int dce_skill_cap();
bool dce_skill_discovered(const string &key);
bool dce_add_practice(const string &key, int amount);
bool dce_skill_gain_rank(const string &key, int ranks);
string dce_skill_progress_text(const string &key);
vector<pair<string, string>> dce_pskill_lines(bool all = false);
// Checks: 70 + 5(attr-10) + 6 skill - difficulty + mods, clamped 5..95.
enum dce_difficulty { DIFF_ROUTINE = 0, DIFF_STANDARD = 20, DIFF_DIFFICULT = 40,
                      DIFF_ADVANCED = 60, DIFF_EXCEPTIONAL = 80 };
int dce_check_chance(const string &skill, int difficulty, int mods = 0,
                     int attr = -1);
const char *dce_likelihood(int chance);
bool dce_check_blocked(const string &context, const string &skill,
                       int mods = 0, int attr = -1);
bool dce_check(const string &skill, int difficulty, int mods,
               const string &context, bool costly, int attr = -1);
int dce_lessons_taken(const string &teacher, const string &key);
int dce_take_lesson(const string &teacher, const string &key);
bool dce_use_based_skills();
void dce_set_practice_foe(const actor *foe, bool defending = false);
bool dce_meaningful_foe(const monster &m);
bool dce_practice_against(const string &key, const monster *foe, bool defence);
void dce_practice_native(skill_type sk, int deg);
int dce_spell_rank(spell_type spell);
string dce_spell_progress_text(spell_type spell);
void dce_spell_practice(spell_type spell);
// Attributes: base, worn equipment, temporary, effective.
int dce_attr_base(int attr);
int dce_attr_equipment(int attr);
int dce_attr_temporary(int attr);
int dce_attr_effective(int attr);
void dce_attr_add_temporary(int attr, int amount, int aut, const string &source);
/// Timed Str/Int/Dex effects, folded into the native stat.
int dce_attr_timed_stat(int stat);
void dce_attr_expire();
void dsys_skill_milestone(const string &skill, int level);

// ---------------------------------------------------------------------------
// Supplies, practical and milestone actions (dce-supplies.cc, dce-actions.cc)
// ---------------------------------------------------------------------------
const char *dce_passage_kind_name(int kind);
bool dce_reveal_link(const string &key);
int dce_starting_hp_preview(int con);
string dce_supply_kind(const item_def &item);
item_def dce_make_supply(const string &kind, int n);
void dce_give_supply(const string &kind, int n);
int dce_supply_count(const string &kind);
string dce_supply_name(const item_def &item);
string dce_supply_description(const item_def &item);
int dce_food_regen_bonus();
string dce_notebook_text();
bool dce_use_supply(item_def &item);
bool dce_field_treatment();
int dce_attack_damage_pct();
int dce_to_hit_pct(const actor *attacker, bool consume);
bool dce_try_disarm(const coord_def &p);
bool dce_bypass_machine(monster &m);
void dce_actions_turn();
bool dce_distracted(const monster &m);
bool dce_has_ability(ability_type a, bool include_unusable);
spret dce_use_ability(ability_type a);
bool dce_resist_displacement();
bool dce_blast_trap_at(const coord_def &p);
void dce_forget_blast_trap(const coord_def &p);
bool dce_detonate_remote_charges();

// ---------------------------------------------------------------------------
// Creature intelligence and social play (dce-social.cc)
// ---------------------------------------------------------------------------
enum dce_intel { DI_MINDLESS, DI_INSTINCTIVE, DI_ANIMAL, DI_LIMITED,
                 DI_SAPIENT, DI_ADVANCED };
enum dce_att { DA_HOSTILE, DA_WARY, DA_NEUTRAL, DA_FRIENDLY, DA_ALLIED,
               DA_SURRENDERED };
int dce_intel_class(const monster &m);
const char *dce_intel_name(int c);
string dce_faction_of(const monster &m);
string dce_faction_name(const string &f);
void dce_social_profile(monster &m);
int dce_attitude(const monster &m);
const char *dce_attitude_name(int a);
const char *dce_attitude_symbol(int a);
const char *dce_attitude_colour(int a);
void dce_set_wary(monster &m);
int dce_relationship(const monster &m);
const char *dce_relationship_status(int r);
bool dce_relationship_event(monster &m, const string &key, int delta);
void dce_note_treated(monster &m);
int dce_faction_rep(const string &f);
const char *dce_faction_tier(int r);
bool dce_faction_event(const string &f, const string &event, int delta,
                       const string &instance);
vector<pair<string, string>> dce_reputation_lines();
int dce_social_resistance(const monster &m);
int dce_social_situation(const monster &m, const string &skill, bool physical,
                         vector<string> *why = nullptr);
int dce_social_chance(const monster &m, const string &skill, int attr,
                      int difficulty, int extra = 0, bool physical = false);
void dce_social_escalate(monster &m);
void dce_social_offence(monster &victim, const string &type);
void dce_mark_owned_goods();
bool dce_take_item(item_def &it);
void dce_social_attacked(monster &m);
void dce_social_died(monster &m, bool by_player);
void dce_grant_passage(const string &f);
void dce_social_turn();
void dce_reveal_intent(monster &m);
bool dce_try_surrender(monster &t, bool ok);
vector<pair<string, string>> dce_talk_option_lines(monster &m);
bool dce_talk_to(monster &m);
bool dce_talk();
vector<pair<string, string>> dce_inspect_lines(const monster &m);
/// Remember something the crawler saw a kind of creature do (venom, a
/// spell): every creature of that kind shows it on inspection afterwards.
void dce_learn_species(const monster &m, const string &trait,
                       bool announce = true);
vector<pair<string, string>> dce_social_notes();
bool dce_owes_restitution(const string &f);
int dce_restitution_owed(const string &f);
void dce_pay_restitution(const string &f);
string dce_district_boss_hint();
void dce_district_encounters();
string dce_quest_lead();
// Recruitment (dce-companion.cc)
int dce_companion_count();
bool dce_recruit_possible(const monster &m);
string dce_recruit_label(const monster &m);
string dce_recruit_skill(const monster &m);
string dce_recruit_cost(const monster &m);
bool dce_recruit(monster &m, const string &how);
// System hooks (dsystem.cc)
string dsys_last_cause(const monster &mons);
void dsys_social_attempt(monster &mons, const string &skill, bool ok);
void dsys_social_success(monster &mons, const string &how);
