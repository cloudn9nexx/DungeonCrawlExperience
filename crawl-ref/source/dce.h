/**
 * @file
 * @brief Dungeon Crawl Experience (Milestone 04): sponsor data, interactive
 *        stations and the Lua helpers the Kettleworks content uses.
**/

#pragma once

#include <string>

struct lua_State;
struct JsonNode;

/// The arrival vault a sponsored crawler gets instead of an ordinary D:1.
#define DCE_ARRIVAL_MAP "dce_kettleworks"

// startup.cc: a new character, before the first level is generated.
void dce_new_game();
/// This game was started from the sponsor's office (DCE_SPONSOR was set).
bool dce_sponsored();
// tileweb.cc: the "dce" member of the "ui" object (JSON text, or empty).
std::string dce_ui_json();
// tileweb.cc: control message "dce_act" {id, opt}. Returns true if handled.
bool dce_handle_act(const JsonNode *node);
// tileweb.cc: control message "dce_box" {id}: the sponsor sends a box.
bool dce_handle_box(const JsonNode *node);
// dlua.cc
void dluaopen_dce(lua_State *ls);

// --- Milestone 05 ---------------------------------------------------------
struct bolt;
class monster;
class actor;
struct coord_def;

/// Sponsored game: the world rules below (conduction, deeds) apply.
bool dce_world_active();
/// ng-setup.cc: an Earth background replaces the job's kit and skills.
/// Returns false (job kit as usual) when the sponsor gave none.
bool dce_give_background();
/// startup.cc: the background's title (DCSS does not save chr_class_name).
void dce_restore_title();
/// beam.cc: an electric beam is in a cell. Returns true if it grounded in
/// water (conduction happens once per beam).
bool dce_beam_cell(const bolt &beam, const coord_def &c);
// A jolt that reaches a device cell without a beam (lightning rod arcs).
bool dce_shock_device(const coord_def &c);
/// Electricity spreading from a water cell through connected water. Hits
/// everyone standing in that water (not flying), reduced by distance and
/// electricity resistance. Returns how many were hit.
int dce_conduct(const coord_def &origin, int raw, const actor *agent,
                const std::string &source, int maxdist, int cap,
                const actor *skip = nullptr, const actor *skip2 = nullptr);
/// mon-death.cc: a monster died (deeds for the sponsor layer).
void dce_monster_died(const monster &mons, int killer, int killer_index);
