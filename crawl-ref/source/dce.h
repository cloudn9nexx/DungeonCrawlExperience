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
// dlua.cc
void dluaopen_dce(lua_State *ls);
