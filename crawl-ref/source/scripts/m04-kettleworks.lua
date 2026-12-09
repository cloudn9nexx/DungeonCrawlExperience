-- Milestone 04 check: the Kettleworks replaces D:1 and its stations work.
--   ./crawl -script m04-kettleworks.lua [first_seed] [count]
-- For each seed and each of three sponsor set-ups: generates D:1, checks the
-- map, every station and zone, the crew's attitude and the escort; then runs
-- the stations in sequence (as the browser's "dce_act" would) and checks
-- their effects on terrain, items, monsters and the run state. Prints one
-- line per case; raises an error (nonzero exit) if anything fails.

local args = script.simple_args()
local first = tonumber(args[1] or "1")
local count = tonumber(args[2] or "10")

local SETUPS = {
  { "patron=board;recruit=marrow;aid=schematics", "hostile" },
  { "patron=lamp;recruit=ysolde;aid=beacon", "peaceful" },
  { "patron=quay;recruit=pell;aid=escort;memorial=Ada", "peaceful" },
}

local failures = 0
local problems

local function check(ok, what)
  if not ok then problems[#problems + 1] = what end
  return ok
end

local function station(id)
  return dgn.find_marker_positions_by_prop("dce_station", id)[1]
end

local function stand_by(id)
  local p = station(id)
  if not p then return false end
  for dx = -1, 1 do
    for dy = -1, 1 do
      local x, y = p.x + dx, p.y + dy
      if (dx ~= 0 or dy ~= 0) and dgn.is_passable(x, y)
         and not dgn.mons_at(x, y) then
        you.moveto(x, y)
        return true
      end
    end
  end
  return false
end

local function act(id, k)
  check(stand_by(id), "cannot stand by " .. id)
  dce_act(id, k)
end

local function count_feat(name)
  local n = 0
  local gxm, gym = dgn.max_bounds()
  for x = 1, gxm - 2 do
    for y = 1, gym - 2 do
      if dgn.feature_name(dgn.grid(x, y)) == name then n = n + 1 end
    end
  end
  return n
end

local function items_near(zone)
  local n = 0
  for _, p in ipairs(dgn.find_marker_positions_by_prop("dce_zone", zone)) do
    n = n + #dgn.items_at(p.x, p.y)
  end
  return n
end

local function ui_has(near_id, opt_k)
  local p = station(near_id)
  local s = dce_ui(near_id .. "@" .. p.x .. "," .. p.y)
  return s:find('"k":"' .. opt_k .. '"', 1, true) ~= nil, s
end

for seed = first, first + count - 1 do
  for _, setup in ipairs(SETUPS) do
    problems = { }
    debug.reset_rng(seed)
    dgn.reset_level()
    debug.reset_player_data()
    debug.dungeon_setup()
    dce_new_game(setup[1])
    debug.goto_place("D:1")
    debug.generate_level()

    local st = dgn.persist.dce.st
    local sp = dgn.persist.dce.sp
    check(dgn.persist.dce and sp.patron, "sponsor data missing")
    for _, id in ipairs({ "uplink", "lift", "boiler", "pump", "cells", "rig",
                          "archive", "manuals", "broker", "core" }) do
      check(station(id), "station " .. id .. " missing")
    end
    check(count_feat("deep_water") > 50, "gallery not flooded")
    check(count_feat("iron_grate") >= 20, "cell grates missing")
    check(count_feat("sealed_door") == 2, "archive seals missing")
    local _, crew_att = dce.count_named("Lamplighter")
    check(crew_att == setup[2], "crew " .. tostring(crew_att) .. " not " .. setup[2])
    local esc = dce.count_named("Tobin Reeve")
    check((esc > 0) == (sp.aid == "escort"), "escort mismatch")
    check((station("memorial") ~= nil) == (sp.memorial ~= nil), "memorial mismatch")
    local nspec, spec_att = dce.count_named("specimen")
    check(nspec >= 4, "specimens missing")
    -- Caged specimens do not stop travel; they turn when released.
    check(spec_att == "peaceful", "caged specimens " .. tostring(spec_att))

    -- Uplink: the aid.
    if sp.aid == "schematics" then
      act("uplink", "map")
      check(st.mapped, "schematics not applied")
    elseif sp.aid == "beacon" then
      act("uplink", "drop")
      check(items_near("pad") >= 3, "supply drop missing")
    end
    -- Boiler: steam in the east manifold.
    act("boiler", "east")
    local e = dgn.find_marker_positions_by_prop("dce_zone", "steam_e")[1]
    check(dgn.cloud_at(e.x, e.y) == "steam", "no steam in east manifold")
    -- Pump: drain.
    act("pump", "drain")
    check(count_feat("deep_water") == 0 and st.gallery == "drained",
          "gallery not drained")
    -- Archive: patron/recruit dependent ways in.
    local has_w = ui_has("archive", "warrant")
    local has_b = ui_has("archive", "badge")
    local has_p = ui_has("archive", "pick")
    check(has_w == (sp.patron == "board"), "warrant option mismatch")
    check(has_b == (sp.recruit == "marrow"), "badge option mismatch")
    check(has_p == (sp.recruit == "pell"), "pick option mismatch")
    act("archive", sp.patron == "board" and "warrant" or "force")
    check(st.archive == "open" and count_feat("sealed_door") == 0,
          "archive did not open")
    act("manuals", "fighting")
    check(st.manual == "fighting", "manual not taken")
    act("manuals", "log")
    check(st.log, "log not read")
    -- Containment: free the captive.
    act("cells", "captive")
    local _, nell = dce.count_named("Nell Cask")
    check(nell == "friendly", "Nell not freed: " .. tostring(nell))
    if setup[2] == "hostile" then
      local _, c2 = dce.count_named("Lamplighter")
      check(c2 == "peaceful", "freeing Nell did not calm the crew")
    end
    -- Core: a different ending per set-up.
    if sp.patron == "board" then
      act("core", "prime")
      check(st.core == "primed", "not primed")
      act("lift", "board")
      check(st.core == "sent_board" and items_near("lift") >= 3,
            "board delivery failed")
    elseif sp.patron == "lamp" then
      act("broker", "promise")
      check(st.promise == "lamp", "promise failed")
      act("core", "prime")
      act("lift", "lamp")
      check(st.core == "sent_lamp", "lamp delivery failed")
    else
      act("core", "vent")
      check(st.core == "vented" and not st.power, "vent failed")
      -- With the log read, the remaining cells stay shut.
      check(st.cells ~= "open", "cells opened despite the shutdown codes")
      act("rig", "plate")
      check(not st.rig_used, "rig worked without power")
    end
    if station("memorial") then
      act("memorial", "take")
      check(st.memorial_taken, "memorial not taken")
    end
    local ui = dce_ui("")
    check(ui:find('"core":"' .. st.core .. '"', 1, true), "ui lacks core state")
    -- The same through the engine (what tileweb.cc sends), next to a station.
    stand_by("uplink")
    local sent = dce.ui_json()
    check(sent:find('"id":"uplink"', 1, true) and sent:find('"core":"' .. st.core .. '"', 1, true),
          "engine ui json wrong: " .. sent:sub(1, 80))

    local line = string.format("seed %d %-40s core=%s crew=%s ev=%d",
                               seed, setup[1], st.core, tostring(crew_att),
                               #dgn.persist.dce.ev)
    if #problems > 0 then
      failures = failures + 1
      print(line .. "  FAIL: " .. table.concat(problems, "; "))
    else
      print(line .. "  ok")
    end
  end
end

-- Paths the sequence above does not take: betrayal, bonding, purge.
local function fresh(seed, setup)
  debug.reset_rng(seed)
  dgn.reset_level()
  debug.reset_player_data()
  debug.dungeon_setup()
  dce_new_game(setup)
  debug.goto_place("D:1")
  debug.generate_level()
  return dgn.persist.dce.st
end
local function has_event(id)
  for _, e in ipairs(dgn.persist.dce.ev) do
    if e.id == id then return true end
  end
  return false
end
for seed = first, first + count - 1 do
  problems = { }
  -- Betrayal: promise the Lamplighters the Heartstone, then send it to the Board.
  local st = fresh(seed, "patron=lamp;recruit=ysolde;aid=beacon")
  act("broker", "promise")
  check(st.promise == "lamp", "promise not recorded")
  act("core", "prime")
  act("lift", "board")
  local _, att = dce.count_named("Lamplighter")
  check(st.core == "sent_board" and att == "hostile" and has_event("betrayed"),
        "betrayal: core=" .. tostring(st.core) .. " crew=" .. tostring(att))
  -- Bonding: mutations (its experience goes to DCSS's pool, applied next turn).
  st = fresh(seed, "patron=quay;recruit=pell;aid=escort")
  act("core", "attune_regen")
  check(st.core == "attuned"
        and you.get_base_mutation_level("regeneration") > 0
        and you.get_base_mutation_level("electricity resistance") > 0,
        "bonding: core=" .. tostring(st.core))
  -- Purge: gas fills the specimen cells.
  st = fresh(seed, "patron=board;recruit=marrow;aid=schematics")
  act("cells", "purge")
  local gassed = 0
  for _, p in ipairs(dgn.find_marker_positions_by_prop("dce_zone", "cell")) do
    if dgn.cloud_at(p.x, p.y) ~= "none" then gassed = gassed + 1 end
  end
  check(st.purged and gassed >= 20, "purge: clouds in " .. gassed .. " cells")
  local line = string.format("seed %d betrayal/bonding/purge", seed)
  if #problems > 0 then
    failures = failures + 1
    print(line .. "  FAIL: " .. table.concat(problems, "; "))
  else
    print(line .. "  ok")
  end
end

-- A plain game (no sponsor) keeps an ordinary D:1.
for seed = first, first + count - 1 do
  debug.reset_rng(seed)
  dgn.reset_level()
  debug.reset_player_data()
  debug.dungeon_setup()
  dce_new_game("")
  debug.goto_place("D:1")
  debug.generate_level()
  local plain = station("uplink") == nil and count_feat("sealed_door") == 0
  print(string.format("seed %d plain game: %s", seed,
                      plain and "ordinary D:1  ok" or "Kettleworks  FAIL"))
  if not plain then failures = failures + 1 end
end

print(string.format("%d failures", failures))
if failures > 0 then error("m04 kettleworks check failed") end
