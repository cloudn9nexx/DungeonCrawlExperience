/**
 * @file
 * @brief The System: the dungeon's controlling intelligence. Achievements,
 *        reward boxes, interventions, rescues and settlement consequences.
**/

#pragma once

#include <string>

#include "item-def.h"
#include "killer-type.h"
#include "object-class-type.h"

using std::string;

class monster;
class actor;

// Reward box tiers (stored in item.plus).
enum box_tier
{
    BOX_CARDBOARD,
    BOX_STEEL,
    BOX_GILDED,
    BOX_PRISMATIC,
    NUM_BOX_TIERS,
};

// --- hooks called from the engine ---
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

// --- reward boxes ---
const char *dsys_box_tier_name(int tier);
item_def dsys_make_box_item(int tier, const string &reason);
void dsys_give_box(int tier, const string &reason);
bool dsys_open_box(item_def &box);
string dsys_box_description(const item_def &box);

// --- display ---
/// The System introduces itself (once per game; new games and old saves).
void dsys_greet();
string dsys_achievement_summary();
/// Claimed achievements in claim order: (title, System comment).
vector<pair<string, string>> dsys_achievement_list();
int dsys_achievement_count();
