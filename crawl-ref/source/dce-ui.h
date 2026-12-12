/**
 * @file
 * @brief Browser interface data (presentation only): the crawler's
 *        attributes, the known district network, companions, objectives
 *        and the engine events the interface animates (creature damage and
 *        deaths, terrain changes in view, reward box reveals, boss sightings).
 *
 * Everything here reads game state; nothing changes it or what is saved.
 * The data is written into WebTiles messages by tileweb.cc.
**/

#pragma once

#ifdef USE_TILE_WEB

#include "coord-def.h"

struct item_def;

/// Fields of the "ui" object (tileweb.cc _ra_write_ui): crawler, world,
/// companions, contracts and per-item interface extras.
/// Positions are written relative to `origin`, as the WebTiles map is.
void dce_ui_write_fields(const coord_def &origin);

/// Engine events since the last call, as "ra_events" in the open player
/// message (written only when there are any).
void dce_ui_write_events(const coord_def &origin);

/// One-off description messages ("ra_desc") for the interface's inspection
/// panels. They take no game time.
void dce_ui_send_item_desc(const item_def &item, int slot, int floor_index);
void dce_ui_send_cell_desc(const coord_def &origin, const coord_def &pos);

#endif
