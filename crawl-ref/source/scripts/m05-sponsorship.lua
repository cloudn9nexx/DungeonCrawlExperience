-- Milestone 05 check: Earth backgrounds, conduction, devices, deeds, boxes,
-- rival boxes, the telegraphed reactor hazard and the settlement-relevant
-- state (who killed whom, captive fate).
--   ./crawl -script m05-sponsorship.lua [first_seed] [count]
-- Prints one line per case; raises an error (nonzero exit) on any failure.

local args = script.simple_args()
local first = tonumber(args[1] or "1")
local count = tonumber(args[2] or "3")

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

local function opts_of(id)
  local p = station(id)
  return dce_ui(id .. "@" .. p.x .. "," .. p.y)
end

local function has_opt(id, k)
  return opts_of(id):find('"k":"' .. k .. '"', 1, true) ~= nil
end

local function zone(name)
  return dgn.find_marker_positions_by_prop("dce_zone", name)
end

local function setup(seed, terms)
  debug.reset_rng(seed)
  dgn.reset_level()
  debug.reset_player_data()
  debug.dungeon_setup()
  dce_new_game(terms)
  debug.goto_place("D:1")
  debug.generate_level()
  return dgn.persist.dce.st, dgn.persist.dce.sp
end

-- Shallow water cells of the gallery that nobody stands on.
local function gallery_shallow(n)
  local out = { }
  local gxm, gym = dgn.max_bounds()
  for y = 1, gym - 2 do
    for x = 1, 14 do
      if dgn.feature_name(dgn.grid(x, y)) == "shallow_water"
         and not dgn.mons_at(x, y) and #out < n then
        out[#out + 1] = { x = x, y = y }
      end
    end
  end
  return out
end

local function report(seed, name)
  if #problems == 0 then
    print(string.format("seed %d %-34s ok", seed, name))
  else
    failures = failures + 1
    print(string.format("seed %d %-34s FAIL: %s", seed, name,
                        table.concat(problems, "; ")))
  end
end

local function tick(n)
  for _ = 1, n do dce_tick({ }, nil, nil, nil, nil) end
end

for seed = first, first + count - 1 do
  -- 1. Backgrounds: kit, skills, title, knowledge (applied as at creation).
  for _, case in ipairs({
      { "electrician", "rod", "lightning rod", "Evocations", 3 },
      { "plumber", "phial", "phial of floods", "Maces & Flails", 3 },
      { "nurse", "shears", "heal wounds", "Stealth", 2 } }) do
    problems = { }
    debug.reset_rng(seed)
    dgn.reset_level()
    debug.reset_player_data()
    local raw = "crawler=t;bg=" .. case[1] .. ";circ=" .. case[2] .. ";views=50"
    check(dce_give_background(raw), "background not applied")
    local inv = dce.inv()
    check(inv:find(case[3], 1, true), "kit lacks " .. case[3] .. ": " .. inv)
    check(dce.title() == DCE.BACKGROUNDS[case[1]].title, "title " .. dce.title())
    dce_new_game(raw)
    check(dce_title() == DCE.BACKGROUNDS[case[1]].title, "title not restorable")
    check(dgn.persist.dce.st.views == 50, "views0 not taken")
    report(seed, "background " .. case[1])
  end

  -- 1b. Item sets: the plumber's phial and the water box arrive in every
  --     game, whichever evoker the game's item set excluded.
  problems = { }
  local missing = 0
  for s2 = 1, 40 do
    debug.reset_rng(seed * 100 + s2)
    dgn.reset_level()
    debug.reset_player_data()
    local okb, applied = pcall(dce_give_background,
                               "crawler=t;bg=plumber;circ=phial,crew_debt;views=1")
    if not okb or not applied or not dce.inv():find("phial of floods", 1, true) then
      missing = missing + 1
    end
  end
  check(missing == 0, missing .. "/40 plumbers without a phial")
  report(seed, "phial survives item sets")

  -- 2. Conduction (Lua source): a rat in the gallery water dies; deeds,
  --    achievement, views and a box token follow; the eels shrug it off.
  problems = { }
  local st = setup(seed, "crawler=a;bg=electrician;circ=rod;views=0;rival=board")
  local w = gallery_shallow(3)
  check(#w == 3, "no shallow water")
  local rat = dgn.create_monster(w[1].x, w[1].y, "rat")
  local rat2 = dgn.create_monster(w[2].x, w[2].y, "rat")
  local rat3 = dgn.create_monster(w[3].x, w[3].y, "rat")
  check(rat and rat2 and rat3, "rats not placed")
  local eels_before = dce.count_named("electric eel")
  you.moveto(station("uplink").x + 1, station("uplink").y)
  local hit = dce.conduct(w[1].x, w[1].y, 60, 60, 600, "the test current", true)
  check(hit >= 3, "conduction hit " .. hit)
  check(st.deeds.conduct_kills >= 3, "conduct kills " .. tostring(st.deeds.conduct_kills))
  check(st.ach.grounded and st.ach.chain, "achievements missing")
  check(st.views > 100, "views " .. st.views)
  check((st.tokens or 0) >= 1, "no box token")
  check(st.exceptional == nil or st.exceptional == "open", "exceptional state")
  check(dce.count_named("electric eel") == eels_before, "eels died")
  -- The browser's sponsor desk: offers follow deeds; a box costs a token.
  local offers = DCE.box_offers()
  local ids = { }
  for _, b in ipairs(offers) do ids[b.id] = true end
  check(ids.med and ids.spark and ids.water, "box offers")
  local t0 = st.tokens
  check(dce_box("med"), "box not sent")
  check(st.tokens == t0 - 1, "token not spent")
  local x, y = you.pos()
  check(#dgn.items_at(x, y) >= 2, "box items missing")
  st.tokens = 1
  check(dce_box("water"), "water box not sent")
  local names = { }
  for _, it in ipairs(dgn.items_at(x, y)) do names[#names + 1] = it.name() end
  check(table.concat(names, "|"):find("phial of floods"), "no phial in the box: " .. table.concat(names, "|"))
  st.tokens = 0
  check(not dce_box("med"), "box sent without a token")
  report(seed, "conduction + deeds + boxes")

  -- 2b. Pump catwalk (playtest pass): the pump console can be reached and
  --     used from dry floor; the arc breaker then hurts what is in the water
  --     and not the crawler on the catwalk.
  problems = { }
  st = setup(seed, "crawler=a;bg=plumber;views=0")
  local function wet(x, y)
    local f = dgn.feature_name(dgn.grid(x, y))
    return f == "shallow_water" or f == "deep_water"
  end
  local pj = station("pump")
  local dry, water
  for dx = -1, 1 do
    for dy = -1, 1 do
      local x, y = pj.x + dx, pj.y + dy
      if (dx ~= 0 or dy ~= 0) and dgn.is_passable(x, y) then
        if wet(x, y) then water = water or { x = x, y = y }
        elseif not dry then dry = { x = x, y = y } end
      end
    end
  end
  check(dry and water, "pump console needs dry and wet neighbours")
  -- Reachable from the intake without stepping into water.
  local u = station("uplink")
  local seen, queue, found = { }, { { x = u.x + 1, y = u.y } }, false
  seen[(u.x + 1) .. "," .. u.y] = true
  while #queue > 0 and not found do
    local c = table.remove(queue, 1)
    if dry and c.x == dry.x and c.y == dry.y then found = true end
    for dx = -1, 1 do
      for dy = -1, 1 do
        local x, y = c.x + dx, c.y + dy
        local k = x .. "," .. y
        if not seen[k] and dgn.is_passable(x, y) and not wet(x, y)
           and dgn.feature_name(dgn.grid(x, y)) ~= "metal_statue" then
          seen[k] = true
          queue[#queue + 1] = { x = x, y = y }
        end
      end
    end
  end
  check(found, "catwalk not reachable dry from the intake")
  if dry and water then
    you.moveto(dry.x, dry.y)
    local hp0 = you.hp()
    local rats0 = dce.count_named("rat")
    check(dgn.create_monster(water.x, water.y, "rat"), "rat not placed")
    dce_act("pump", "arc")
    check(you.hp() == hp0, "crawler on the catwalk was hit")
    check(dce.count_named("rat") <= rats0, "rat in the water survived the arc")
  end
  report(seed, "pump catwalk: dry access, arc hits the water")

  -- 3. Beam path: a real lightning bolt over water conducts once.
  problems = { }
  st = setup(seed, "crawler=a;bg=electrician;views=0")
  w = gallery_shallow(6)
  local r1 = dgn.create_monster(w[5].x, w[5].y, "rat")
  local r2 = dgn.create_monster(w[6].x, w[6].y, "rat")
  -- Stand in dry land just east of the gallery? The bolt needs a line: stand
  -- on a water cell's neighbour inside the gallery shallows.
  you.moveto(w[1].x, w[1].y)
  local hits0 = st.deeds.conduct_hits or 0
  dce.test_bolt(w[5].x, w[5].y, 100)
  check(st.saw_conduct, "bolt did not ground in water")
  report(seed, "lightning bolt grounds in water")

  -- 4. Junction: water in the trench shorts the archive lock.
  problems = { }
  st = setup(seed, "crawler=a;bg=nurse;views=0")
  local j = dgn.find_marker_positions_by_prop("dce_device", "junction")[1]
  check(j, "junction missing")
  check(st.archive == "sealed", "archive not sealed")
  check(dce.flood(j.x, j.y, 50), "cannot flood junction")
  you.moveto(station("uplink").x + 1, station("uplink").y)
  tick(1)
  check(st.archive == "open" and st.archive_how == "short", "junction did not short")
  check(st.ach.short, "short achievement")
  check(dgn.feature_name(dgn.grid(zone("seal")[1].x, zone("seal")[1].y)) == "closed_door",
        "seal not opened")
  report(seed, "junction shorts when wet")

  -- 5. Junction by current: flood a trench cell, conduct into it.
  problems = { }
  st = setup(seed, "crawler=a;bg=electrician;views=0")
  local trench = zone("trench")
  local jn = dgn.find_marker_positions_by_prop("dce_device", "junction")[1]
  -- Flood a short run of the trench just below the junction (the junction
  -- cell itself stays dry, so only the shock can open the lock).
  local near = { }
  for _, p in ipairs(trench) do
    if p.x == jn.x and p.y >= jn.y + 1 and p.y <= jn.y + 3 then
      near[#near + 1] = p
    end
  end
  check(#near == 3, "trench below junction: " .. #near)
  for _, p in ipairs(near) do dce.flood(p.x, p.y, 50) end
  st.archive = "sealed"
  -- (The junction cell itself stays dry, so only the shock can open it.)
  dce.conduct(near[#near].x, near[#near].y, 10, 5, 40, "a test spark", true)
  check(st.archive == "open", "shock did not short the junction")
  report(seed, "junction shorts when shocked")

  -- 5b. Lightning rod: the thunderbolt's arc touching the junction shorts it.
  problems = { }
  st = setup(seed, "crawler=a;bg=electrician;circ=rod;views=0")
  jn = dgn.find_marker_positions_by_prop("dce_device", "junction")[1]
  you.moveto(jn.x, jn.y + 2)
  check(st.archive == "sealed", "archive not sealed before rod")
  check(dce.test_rod(jn.x, jn.y, 30), "rod zap failed")
  check(st.archive == "open" and st.archive_how == "short", "rod did not short the junction")
  report(seed, "junction shorts under a lightning rod")

  -- 6. Plumber: back-flow floods the trench and shorts the lock; quiet
  --    valves; hand-cranked drain without power.
  problems = { }
  st = setup(seed, "crawler=b;bg=plumber;circ=phial;views=0")
  check(has_opt("pump", "backflow"), "no backflow option")
  act("pump", "backflow")
  check(st.backflow, "backflow not set")
  check(st.archive == "open" and st.archive_how == "short", "backflow did not short")
  st.power = false
  check(has_opt("pump", "drain"), "no drain option")
  act("pump", "drain")
  check(st.gallery == "drained", "hand-crank drain failed")
  report(seed, "plumber capabilities")

  -- 7. Electrician: bypass, hot-wire the rig after the vent; rig charged by
  --    a shock as well.
  problems = { }
  st = setup(seed, "crawler=c;bg=electrician;circ=rod;views=0")
  check(has_opt("archive", "bypass"), "no bypass option")
  act("archive", "bypass")
  check(st.archive == "open" and st.archive_how == "bypass", "bypass failed")
  st.power = false
  check(has_opt("rig", "hotwire"), "no hotwire option")
  act("rig", "hotwire")
  check(st.rig_charged, "rig not charged")
  check(has_opt("rig", "plate"), "rig still dead")
  report(seed, "electrician capabilities")

  problems = { }
  st = setup(seed, "crawler=c2;bg=nurse;views=0")
  st.power = false
  local rp = station("rig")
  dce_device("rig", "shock", rp.x, rp.y)
  check(st.rig_charged, "shock did not charge rig")
  check(not has_opt("rig", "hotwire"), "nurse has hotwire")
  report(seed, "rig charged by a jolt")

  -- 8. Nurse: potions known, sedated ogre stays peaceful when cells open,
  --    captive freed; Nell's later death is attributed.
  problems = { }
  st = setup(seed, "crawler=d;bg=nurse;views=0;rival=lamp")
  check(has_opt("cells", "sedate"), "no sedate option")
  act("cells", "sedate")
  check(st.sedated, "not sedated")
  act("cells", "open")
  local n_ogre, ogre_att = dce.count_named("specimen ogre")
  check(n_ogre > 0 and ogre_att == "peaceful", "ogre " .. tostring(ogre_att))
  local _, other_att = dce.count_named("specimen jackal")
  check(other_att == "neutral", "other specimens " .. tostring(other_att))
  check(st.cells_by == "crawler", "cells_by")
  check(st.captive and st.nell == "free", "captive not freed")
  check(st.rival_box, "lamp rival box on freeing Nell")
  dce_on_kill("Nell Cask", 2, "monster", "specimen jackal", "friendly",
              "Nell Cask", false)
  check(st.nell == "dead" and st.nell_blame == "crawler",
        "Nell blame " .. tostring(st.nell_blame))
  report(seed, "nurse capabilities + blame")

  -- Blame stays with others when the crawler had no part.
  problems = { }
  st = setup(seed, "crawler=e;bg=plumber;views=0")
  dce_on_kill("Lamplighter cutter", 2, "monster", "goblin", "hostile",
              "Lamplighter cutter", false)
  check(st.crew_dead == 1 and (st.crew_killed or 0) == 0, "crew blame wrong")
  dce_on_kill("Lamplighter cutter", 2, "you", "", "hostile",
              "Lamplighter cutter", false)
  check(st.crew_killed == 1, "crawler kill not blamed")
  report(seed, "crew deaths attributed")

  -- 9. Reactor hazard: telegraphed one turn ahead, never on the crawler's
  --    cell, bursts exactly where it was announced.
  problems = { }
  st = setup(seed, "crawler=f;bg=plumber;views=0;rival=board")
  act("core", "prime")
  check(st.core == "primed", "not primed")
  check(st.rival_box, "board rival box on priming")
  local seen, bursts = 0, 0
  local sparks_hit = 0
  for _ = 1, 200 do
    local px, py = you.pos()
    tick(1)
    if st.pending then
      seen = seen + 1
      local p = st.pending
      check(not (p.x == px and p.y == py), "telegraphed on the crawler")
      check(math.max(math.abs(p.x - px), math.abs(p.y - py)) >= 2,
            "telegraph too close")
      -- Every cell of the burst is marked now, none is the crawler's.
      check(p.cells and #p.cells >= 1, "burst cells not announced")
      local bait
      for i, c in ipairs(p.cells or { }) do
        check(dgn.cloud_at(c.x, c.y) ~= nil, "burst cell not marked")
        check(not (c.x == px and c.y == py), "burst cell on the crawler")
        -- A rat waits on a spark cell: the burst must jolt it.
        if p.kind == "sparks" and not bait and not dgn.mons_at(c.x, c.y) then
          bait = dgn.create_monster(c.x, c.y, "rat")
          if bait then bait = { x = c.x, y = c.y, hp = bait.hp, mon = bait } end
        end
      end
      tick(1)
      bursts = bursts + 1
      for _, c in ipairs(p.cells or { }) do
        check(dgn.cloud_at(c.x, c.y) ~= nil, "no burst on an announced cell")
      end
      if bait then
        local m = dgn.mons_at(bait.x, bait.y)
        check(not m or m.hp < bait.hp, "spark burst did not jolt the rat")
        sparks_hit = sparks_hit + 1
      end
      -- Clear clouds so the next case is clean.
    end
    if you.hp() < 10 then
      -- Keep the test character alive; damage is incidental here.
      you.moveto(station("uplink").x + 1, station("uplink").y)
    end
  end
  check(seen >= 10, "too few telegraphs: " .. seen)
  check(sparks_hit >= 1, "no spark burst tested")
  report(seed, "reactor hazard telegraphed")

  -- 10. Interface data carries the run's deeds and offers.
  problems = { }
  st = setup(seed, "crawler=g;bg=electrician;views=10;note=lift;rival=quay")
  dce_sight({ key = "core" })
  check(st.rival_box, "quay box on sight of the core")
  DCE.add_views(200, "test")
  local js = dce_ui("")
  for _, f in ipairs({ '"bg":"electrician"', '"views":', '"tokens":',
                       '"boxes":[', '"rival":"quay"', '"note":"lift"',
                       '"ach":' }) do
    check(js:find(f, 1, true), "ui lacks " .. f)
  end
  report(seed, "interface data")
end

-- Plain games stay ordinary: no conduction.
problems = { }
setup(first, "")
check(not DCE.active(), "plain game active")
report(first, "plain game inactive")

if failures > 0 then
  error(failures .. " failures")
end
print("0 failures")
