------------------------------------------------------------------------------
-- dce.lua: Dungeon Crawl Experience — the Kettleworks (Milestone 04) and the
-- sponsorship, deeds, Earth backgrounds and conduction layer (Milestone 05).
--
-- The sponsor's terms arrive from the browser (dce.cc, DCE_SPONSOR) and live
-- in dgn.persist.dce with the run's state, so they are saved with the game.
-- Deeds come from the engine (dce_on_kill, dce_on_conduct, dce_device) and
-- from stations; they raise the crawler's views, earn achievements and the
-- sponsor's box tokens, and the browser settles them into the ledger.
-- Stations are map cells with a portal_desc marker property "dce_station";
-- the browser lists their options (dce_ui) and runs one (dce_act).
--
-- Original content for this project (GPL-2.0-or-later). Uses only DCSS's own
-- dlua API plus the small "dce" library in dce.cc.
------------------------------------------------------------------------------

DCE = DCE or { }

-- ---------------------------------------------------------------------------
-- State
-- ---------------------------------------------------------------------------

local function D()
  if not dgn.persist.dce then
    dgn.persist.dce = { sp = { }, st = { }, ev = { } }
  end
  return dgn.persist.dce
end

local function SP() return D().sp end
local function ST() return D().st end

local function parse_terms(raw)
  local sp = { }
  for k, v in string.gmatch(raw or "", "([%w_]+)=([^;]*)") do
    sp[k] = v
  end
  return sp
end

function dce_new_game(raw)
  local d = { sp = { }, ev = { },
              st = { core = "sealed", power = true, gallery = "flooded",
                     cells = "locked", archive = "sealed", turn = 0 } }
  d.sp = parse_terms(raw)
  local st = d.st
  st.views0 = tonumber(d.sp.views or "0") or 0
  st.views = st.views0
  st.tokens = 0
  st.boxes = { }
  st.ach = { }
  st.deeds = { kills = 0, conduct_kills = 0, conduct_hits = 0, best_chain = 0,
               big = 0, clutch = 0, allies_lost = 0 }
  st.nell = "caged"
  if not d.sp.patron and not d.sp.bg then
    -- A game started without the sponsor phase (tests, imported saves).
    d.sp.none = true
  end
  dgn.persist.dce = d
  -- Conduction and deeds apply to sponsored games only (plain games stay
  -- ordinary DCSS).
  dce.set_active(not d.sp.none)
end

function DCE.active()
  return dgn.persist.dce and not dgn.persist.dce.sp.none
end

-- Asked by the level builder (dungeon.cc) when it makes D:1.
function dce_sponsored()
  return DCE.active() and true or false
end

local SPONSORS = {
  board = "the Assay Board",
  lamp  = "the Lamplighters' fund",
  quay  = "Quay Mutual",
}

-- ---------------------------------------------------------------------------
-- Earth backgrounds (Milestone 05). What a crawler brought from Earth:
-- knowledge (what consoles and hazards mean to them), capabilities (station
-- options only they have) and circumstances (kit, relationships). The DCSS
-- job underneath (Wanderer) is replaced: its kit and skills are not given.
-- ---------------------------------------------------------------------------

local BACKGROUNDS = {
  electrician = {
    title = "Electrician",
    stats = { 11, 11, 10 },
    skills = { evocations = 3, ["maces & flails"] = 1, fighting = 1,
               armour = 1 },
    kit = { "club", "leather armour", "pair of gloves" },
    knows = { power = true, conduction = true },
  },
  plumber = {
    title = "Plumber",
    stats = { 13, 9, 10 },
    skills = { ["maces & flails"] = 3, fighting = 2, armour = 1,
               evocations = 1 },
    kit = { "mace", "leather armour" },
    knows = { pressure = true, pumps = true, conduction = true },
  },
  nurse = {
    title = "ER Nurse",
    stats = { 9, 12, 11 },
    skills = { ["short blades"] = 1, dodging = 2, stealth = 2, fighting = 1 },
    kit = { "dagger", "robe", "potion of curing q:2",
            "potion of heal wounds" },
    knows = { medicine = true },
  },
}
DCE.BACKGROUNDS = BACKGROUNDS

-- Circumstances: what happened to this crawler before the sponsor found them.
local CIRCUMSTANCES = {
  rod = { item = "lightning rod" },          -- took a dead crawler's rod
  -- no_exclude: DCSS 0.34 item sets drop the phial from some games; a
  -- crawler's own phial (or a sponsor's) is not subject to that.
  phial = { item = "no_exclude phial of floods" }, -- pocketed a phial upstairs
  shears = { item = "potion of heal wounds" }, -- a nurse's spare
  crew_debt = { crew = "hostile" },          -- owes the Lamplighters
  crew_friend = { crew = "peaceful" },       -- patched one of them up
  permit = { permit = true },                -- has a Board work permit
}

local function circ(name)
  local list = SP().circ or ""
  for c in string.gmatch(list, "[^,]+") do
    if c == name then return true end
  end
  return false
end

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

local function json_str(s)
  s = tostring(s)
  s = s:gsub('\\', '\\\\'):gsub('"', '\\"'):gsub('\n', '\\n'):gsub('\t', ' ')
  s = s:gsub('[%c]', '')
  return '"' .. s .. '"'
end

local function to_json(v)
  local t = type(v)
  if t == "table" then
    if v.__array or #v > 0 then
      local parts = { }
      for _, x in ipairs(v) do parts[#parts + 1] = to_json(x) end
      return "[" .. table.concat(parts, ",") .. "]"
    end
    local parts = { }
    for k, x in pairs(v) do
      if k ~= "__array" then
        parts[#parts + 1] = json_str(k) .. ":" .. to_json(x)
      end
    end
    return "{" .. table.concat(parts, ",") .. "}"
  elseif t == "string" then
    return json_str(v)
  elseif t == "number" then
    return tostring(v)
  elseif t == "boolean" then
    return v and "true" or "false"
  end
  return "null"
end
DCE.to_json = to_json

local function msg(text, channel)
  crawl.mpr(text, channel or "plain")
end

-- A line in the run's log (the sponsor's ledger reads it) and, when "from"
-- is given, a sponsor-feed message in the browser.
local function note(id, text, from, kind)
  local d = D()
  d.ev[#d.ev + 1] = { id = id, text = text, from = from or "" }
  while #d.ev > 24 do table.remove(d.ev, 1) end
  if from then
    dce.event(to_json({ type = "feed", from = from, text = text,
                        kind = kind or "info" }))
  end
end

local function fx(kind)
  dce.event(to_json({ type = "fx", kind = kind }))
end

local function positions(zone)
  return dgn.find_marker_positions_by_prop("dce_zone", zone)
end

local function station_pos(id)
  local list = dgn.find_marker_positions_by_prop("dce_station", id)
  return list[1]
end

-- The Heartstone's look follows its state (hot in its cage, cage empty,
-- cooled). Tiles only: the console and the rules do not change.
local function core_tile(name)
  local p = station_pos("core")
  if p then pcall(dgn.tile_feat_changed, p.x, p.y, name) end
end

local function player_xy()
  local x, y = you.pos()
  return x, y
end

local function feat_at(x, y)
  return dgn.feature_name(dgn.grid(x, y))
end

local function in_kettleworks()
  return you.in_branch("D") and you.depth() == 1
end

local function bg()
  return BACKGROUNDS[SP().bg or ""]
end

-- What the crawler understands: from their Earth background, the sponsor's
-- schematics, or the engineer's log.
local function knows(topic)
  local b = bg()
  if b and b.knows[topic] then return true end
  local st = ST()
  if topic == "layout" or topic == "pressure" or topic == "pumps" then
    return SP().aid == "schematics" or st.mapped or st.log
           or SP().recruit == "marrow"
  end
  if topic == "conduction" then return st.log or st.saw_conduct end
  return false
end
DCE.knows = knows

local function knows_layout() return knows("layout") end

local function is_bg(id) return SP().bg == id end

local function steam(zone, turns)
  for _, p in ipairs(positions(zone)) do
    dgn.place_cloud(p.x, p.y, "steam", turns)
  end
end

local function items_on(zone, specs)
  local pads = positions(zone)
  local placed = 0
  for i, spec in ipairs(specs) do
    local p = pads[((i - 1) % #pads) + 1]
    if p and dgn.create_item(p.x, p.y, spec) then
      placed = placed + 1
    end
  end
  return placed
end

local function crew_attitude()
  local n, att = dce.count_named("Lamplighter")
  local m, catt = dce.count_named("Orrin Lisk")
  if n + m == 0 then return "gone", 0 end
  return (m > 0 and catt) or att, n + m
end

local function set_crew(att)
  dce.set_attitude("Lamplighter", att)
  dce.set_attitude("Orrin Lisk", att)
end


-- ---------------------------------------------------------------------------
-- Deeds, views and achievements (Milestone 05)
--
-- Views are the audience's attention: they rise only with what the crawler
-- actually does. Every few hundred new views earn the sponsor a box token
-- (the sponsor's support is gated by performance). Achievements are the
-- dungeon's own notice of a deed: views plus a small box at the crawler's
-- feet; the exceptional ones open the sponsor's special delivery.
-- ---------------------------------------------------------------------------

local TOKEN_AT = { 40, 120, 240, 400, 600, 850, 1150 }

local function add_views(n, why)
  local st = ST()
  if not st.views then return end
  st.views = st.views + n
  local gained = st.views - (st.views0 or 0)
  local earned = 0
  for _, t in ipairs(TOKEN_AT) do
    if gained >= t then earned = earned + 1 end
  end
  if gained > TOKEN_AT[#TOKEN_AT] then
    earned = earned + math.floor((gained - TOKEN_AT[#TOKEN_AT]) / 400)
  end
  if earned > (st.earned or 0) then
    st.tokens = (st.tokens or 0) + (earned - (st.earned or 0))
    st.earned = earned
    note("token", "Views are climbing: your sponsor can send a box.",
         "Sponsor desk", "good")
  end
  dce.event(to_json({ type = "views", views = st.views, gain = n,
                      why = why or "" }))
end
DCE.add_views = add_views

local ACHIEVEMENTS = {
  first_blood = { "First blood", 10 },
  grounded = { "Grounded: a kill through the water", 60, "potion of heal wounds" },
  chain = { "Live wire: three caught in one current", 90, "scroll of blinking" },
  short = { "Short circuit: a lock beaten with water or current", 50, "potion of haste" },
  giant = { "Giant killer", 100, "potion of heal wounds", true },
  clutch = { "Close call: a kill at death's door", 40, "potion of curing" },
  liberator = { "Liberator", 60 },
  heartstone = { "Heartstone handled", 80 },
  bonded = { "Lightning in the blood", 120, nil, true },
  blackout = { "Blackout", 80 },
}

local function achieve(id)
  local st = ST()
  st.ach = st.ach or { }
  if st.ach[id] then return end
  local a = ACHIEVEMENTS[id]
  if not a then return end
  st.ach[id] = true
  msg("Achievement: " .. a[1] .. "!", "good")
  note("ach_" .. id, "Achievement: " .. a[1] .. ".", "The dungeon", "good")
  if a[3] then
    local x, y = player_xy()
    dgn.create_item(x, y, a[3])
    msg("A small achievement box pops open at your feet.", "good")
  end
  if a[4] then st.exceptional = st.exceptional or "open" end
  fx("achievement")
  add_views(a[2], a[1])
end
DCE.achieve = achieve

-- Engine: a monster died (dce.cc dce_monster_died).
function dce_on_kill(name, hd, by, killer, att, mname, summoned)
  if not DCE.active() then return end
  local st = ST()
  st.deeds = st.deeds or { kills = 0, conduct_kills = 0, big = 0 }
  local dd = st.deeds
  -- People of the Works: their fate is part of the run's consequences.
  local who
  if mname == "Nell Cask" then who = "nell"
  elseif string.find(mname or "", "Lamplighter", 1, true)
         or mname == "Orrin Lisk" then who = "crew"
  elseif mname == "Tobin Reeve" then who = "escort" end
  local mine = by == "you" or by == "conduct" or by == "ally"
  local released = string.find(killer or "", "specimen", 1, true)
                   and st.cells_by == "crawler"
  if who then
    local blame = (mine or released) and "crawler" or "other"
    if who == "nell" then
      st.nell = "dead"
      st.nell_blame = blame
    elseif who == "crew" then
      st.crew_dead = (st.crew_dead or 0) + 1
      if blame == "crawler" then
        st.crew_killed = (st.crew_killed or 0) + 1
      end
    elseif who == "escort" then
      st.escort = "dead"
    end
    if att == "friendly" then dd.allies_lost = (dd.allies_lost or 0) + 1 end
  end
  if summoned or att == "friendly" then return end
  if not mine then return end
  dd.kills = (dd.kills or 0) + 1
  local xl = you.xl()
  local v = 3 + 2 * hd
  if by == "conduct" then
    dd.conduct_kills = (dd.conduct_kills or 0) + 1
    v = v * 2
  end
  if hd >= xl + 4 then
    dd.big = (dd.big or 0) + 1
    v = v + 40
  end
  add_views(v, "kill")
  if dd.kills == 1 then achieve("first_blood") end
  if by == "conduct" then achieve("grounded") end
  if hd >= xl + 4 then achieve("giant") end
  local hp, mhp = you.hp()
  if hp * 4 <= mhp then
    dd.clutch = (dd.clutch or 0) + 1
    achieve("clutch")
  end
end

-- Engine: electricity went through water (dce.cc dce_conduct).
function dce_on_conduct(hits, kills, by_you, cells, source)
  if not DCE.active() then return end
  local st = ST()
  st.saw_conduct = true
  if not by_you then return end
  local dd = st.deeds
  dd.conduct_hits = (dd.conduct_hits or 0) + hits
  if hits > (dd.best_chain or 0) then dd.best_chain = hits end
  if hits >= 3 then achieve("chain") end
  if hits >= 4 then st.exceptional = st.exceptional or "open" end
  if hits > 0 then add_views(6 * hits, "current") end
end

-- ---------------------------------------------------------------------------
-- Sponsor boxes (Milestone 05). The browser's sponsor desk offers these when
-- the crawler has earned a token; the catalogue follows the crawler's deeds.
-- Costs are in the sponsor's credits; the browser checks and charges them.
-- ---------------------------------------------------------------------------

local BOXES = {
  med = { "Field medic box", "Two potions of heal wounds.", 30,
          { "potion of heal wounds", "potion of heal wounds" } },
  exit = { "Exit box", "Teleportation and blinking scrolls.", 30,
           { "scroll of teleportation", "scroll of blinking" } },
  brawl = { "Brawler's box", "Two potions of might.", 30,
            { "potion of might", "potion of might" } },
  water = { "Plumber's box", "A phial of floods: water on demand.", 45,
            { "no_exclude phial of floods" } },
  spark = { "Lineman's box", "A lightning rod and a potion of resistance.", 50,
            { "lightning rod", "potion of resistance" } },
  armour = { "Plating box", "Two scrolls of enchant armour.", 40,
             { "scroll of enchant armour", "scroll of enchant armour" } },
  special = { "Special delivery", "Something the dungeon never drops: " ..
              "a potion of experience.", 80, { "potion of experience" } },
}

local ASK = { med = "healing", exit = "a way out", brawl = "firepower",
              water = "tools", spark = "tools", armour = "armour" }

function DCE.box_offers()
  local st = ST()
  local dd = st.deeds or { }
  local o = { "med" }
  local hp, mhp = you.hp()
  if dd.clutch and dd.clutch > 0 or hp * 2 < mhp then o[#o + 1] = "exit" end
  if (dd.kills or 0) >= 3 then o[#o + 1] = "brawl" end
  if st.saw_conduct or is_bg("plumber") or is_bg("electrician") then
    if not st.boxes.water then o[#o + 1] = "water" end
    if not st.boxes.spark then o[#o + 1] = "spark" end
  end
  if (dd.kills or 0) >= 6 or (dd.big or 0) > 0 then o[#o + 1] = "armour" end
  if st.exceptional == "open" then o[#o + 1] = "special" end
  local out = { __array = true }
  for _, id in ipairs(o) do
    local b = BOXES[id]
    local asked = st.ask and ASK[id] == st.ask
    out[#out + 1] = { id = id, label = b[1], note = b[2], cost = b[3],
                      asked = asked or false, special = id == "special" }
  end
  return out
end

-- The browser's sponsor desk sends a box (control message dce_box).
function dce_box(id)
  if not DCE.active() then return false end
  local st = ST()
  if (st.tokens or 0) < 1 then return false end
  local ok = false
  for _, b in ipairs(DCE.box_offers()) do
    if b.id == id then ok = true end
  end
  if not ok then return false end
  local b = BOXES[id]
  local x, y = player_xy()
  for _, spec in ipairs(b[4]) do dgn.create_item(x, y, spec) end
  st.tokens = st.tokens - 1
  st.boxes[id] = (st.boxes[id] or 0) + 1
  st.boxes_sent = (st.boxes_sent or 0) + 1
  if id == "special" then st.exceptional = "used" end
  if st.ask and ASK[id] == st.ask then st.ask = nil end
  msg("A sponsor box drops out of the air and bursts open at your feet: " ..
      b[1] .. ".", "good")
  fx("drop")
  note("box_" .. id, "Your sponsor sent: " .. b[1] .. ".", "Sponsor desk",
       "good")
  -- seq: the purchase number, so the sponsor's ledger charges each box once
  -- and refunds one a resumed (older) save never delivered.
  dce.event(to_json({ type = "box", id = id, cost = b[3], seq = st.boxes_sent }))
  return true
end

-- A rival co-sponsor's box: it arrives with their agenda attached.
local RIVAL_BOX = {
  board = { trigger = "primed", note = "Up. To us. — the Assay Board",
            items = { "potion of haste", "scroll of teleportation" } },
  quay = { trigger = "saw_core", note = "Cold. Please. — Quay Mutual",
           items = { "potion of resistance", "potion of heal wounds" } },
  lamp = { trigger = "freed_nell", note = "The stone comes to the drop. " ..
           "— the Lamplighters' fund",
           items = { "potion of heal wounds", "scroll of fog" } },
}

local function rival_moment(trigger)
  local sp, st = SP(), ST()
  local r = RIVAL_BOX[sp.rival or ""]
  if not r or r.trigger ~= trigger or st.rival_box then return end
  st.rival_box = true
  local x, y = player_xy()
  for _, spec in ipairs(r.items) do dgn.create_item(x, y, spec) end
  msg("A box with another sponsor's seal lands at your feet. The note " ..
      "reads: \"" .. r.note .. "\"", "good")
  fx("drop")
  note("rival_box", "Co-sponsor box: \"" .. r.note .. "\"",
       SPONSORS[sp.rival] or "Co-sponsor", "warn")
end
DCE.rival_moment = rival_moment

-- ---------------------------------------------------------------------------
-- Generation-time choices (called from kettleworks.des)
-- ---------------------------------------------------------------------------

-- How the Lamplighter crew receives this crawler.
function DCE.crew_start()
  local sp = SP()
  if circ("crew_debt") then return "hostile" end
  if circ("crew_friend") then return "peaceful" end
  if sp.lamp == "hostile" and sp.patron ~= "lamp" and sp.rival ~= "lamp" then
    return "hostile"
  end
  if sp.patron == "lamp" or sp.rival == "lamp" or sp.recruit == "pell"
     or sp.lamp == "friendly" then
    return "peaceful"
  end
  return "hostile"
end

function DCE.has_escort() return SP().aid == "escort" end
function DCE.memorial() return SP().memorial end

-- ---------------------------------------------------------------------------
-- Instability: after the Heartstone is primed, the Works shakes itself apart
-- until it leaves by the lift (or the reactor is vented). Milestone 05 makes
-- each burst readable and avoidable without softening it: a seam near the
-- crawler shrieks (steam) or crackles (sparks) a turn before it bursts, and
-- a harmless mist marks every cell the burst will hit; it lands on exactly
-- those cells next turn (steam may then drift, as steam does). Playtest pass:
-- spark bursts now jolt whoever stands in them (DCSS "sparks" clouds are
-- only a visual), so a crackling seam is as real a threat as a shrieking one.
-- ---------------------------------------------------------------------------

local function direction(dx, dy)
  local ns = (dy < 0 and "north") or (dy > 0 and "south") or ""
  local ew = (dx < 0 and "west") or (dx > 0 and "east") or ""
  if ns ~= "" and ew ~= "" and math.abs(dx) * 2 >= math.abs(dy)
     and math.abs(dy) * 2 >= math.abs(dx) then
    return ns .. "-" .. ew
  end
  if math.abs(dx) > math.abs(dy) then return ew end
  return ns ~= "" and ns or ew
end

local function burst(p)
  if p.cells then
    for _, c in ipairs(p.cells) do
      if p.kind == "steam" then
        dgn.place_cloud(c.x, c.y, "steam", crawl.random_range(6, 14))
      else
        dgn.place_cloud(c.x, c.y, "sparks", crawl.random_range(2, 3))
        dce.shock(c.x, c.y, crawl.roll_dice(2, 6), "a lashing cable")
      end
    end
  else
    -- A burst announced before this change (an older save).
    dgn.apply_area_cloud(p.x, p.y, 6, 14, 1, 3, p.kind, "", -1)
  end
  if p.kind == "steam" then
    msg("The seam bursts and sprays scalding steam!", "warning")
  else
    msg("The cables lash the floor with sparks!", "warning")
    if dce.is_water(p.x, p.y) then
      dce.conduct(p.x, p.y, crawl.roll_dice(2, 6), 4, 30, "a lashing cable")
    end
  end
  fx("shake")
end

local function telegraph()
  local x, y = player_xy()
  for _ = 1, 12 do
    local dx, dy = crawl.random_range(-5, 5), crawl.random_range(-5, 5)
    local d = math.max(math.abs(dx), math.abs(dy))
    local cx, cy = x + dx, y + dy
    if d >= 2 and dgn.in_bounds(cx, cy) and dgn.is_passable(cx, cy)
       and you.see_cell(cx, cy) then
      local kind = crawl.coinflip() and "steam" or "sparks"
      -- The burst's cells: the seam and up to two open neighbours (never
      -- the crawler's own cell), each marked now.
      local cells = { { x = cx, y = cy } }
      local around = { }
      for ax = -1, 1 do
        for ay = -1, 1 do
          local nx, ny = cx + ax, cy + ay
          if (ax ~= 0 or ay ~= 0) and dgn.in_bounds(nx, ny)
             and dgn.is_passable(nx, ny) and not (nx == x and ny == y) then
            around[#around + 1] = { x = nx, y = ny }
          end
        end
      end
      for _ = 1, 2 do
        if #around == 0 then break end
        local i = crawl.random_range(1, #around)
        cells[#cells + 1] = around[i]
        table.remove(around, i)
      end
      for _, c in ipairs(cells) do
        dgn.place_cloud(c.x, c.y, "thin mist", 2)
      end
      msg("A seam to the " .. direction(dx, dy) .. " starts to " ..
          (kind == "steam" and "shriek" or "crackle") .. "!", "warning")
      dce.event(to_json({ type = "hazard", x = cx, y = cy, kind = kind }))
      return { x = cx, y = cy, kind = kind, cells = cells }
    end
  end
  return nil
end

-- Devices that react to water arriving on (or next to) them.
local function check_wet_devices()
  local st = ST()
  if st.archive ~= "sealed" then return end
  for _, p in ipairs(dgn.find_marker_positions_by_prop("dce_device",
                                                       "junction")) do
    if dce.is_water(p.x, p.y) then
      dce_device("junction", "wet", p.x, p.y)
      return
    end
  end
end

function dce_tick(data, triggerable, triggerer, marker, ev)
  if not DCE.active() then return end
  local st = ST()
  st.turn = (st.turn or 0) + 1
  if not in_kettleworks() then return end
  check_wet_devices()
  if st.core ~= "primed" then
    st.pending = nil
    return
  end
  st.unstable = (st.unstable or 0) + 1
  if st.pending then
    local p = st.pending
    st.pending = nil
    burst(p)
  elseif crawl.one_chance_in(5) then
    st.pending = telegraph()
  end
  if st.unstable == 40 then
    note("unstable", "The Works is tearing itself apart. Get the Heartstone out.",
         "Uplink", "warn")
  end
end

-- Engine (dce.cc): a device was shocked by electricity (a beam or charged
-- water reached it), or Lua found it wet.
function dce_device(id, what, x, y)
  if not DCE.active() then return end
  local st = ST()
  if id == "junction" then
    if st.archive ~= "sealed" then return end
    DCE.open_archive("short")
    dgn.noisy(15, x, y)
    fx("arc")
    msg("The junction box under the archive lock shorts out with a bang. " ..
        "The seals release.", "warning")
    note("archive_short", "The archive lock shorted out (" ..
         (what == "wet" and "flooded" or "shocked") .. ").", "Uplink")
    achieve("short")
  elseif id == "rig" then
    if st.rig_used or st.rig_charged then return end
    st.rig_charged = true
    fx("arc")
    msg("The welding rig's capacitor drinks the current and hums.", "good")
    note("rig_charged", "Your crawler charged the arc rig with lightning.",
         "Uplink")
  end
end

-- ---------------------------------------------------------------------------
-- Story triggers (player enters line of sight of a marked spot)
-- ---------------------------------------------------------------------------

local SIGHTS = {
  boiler = "Boilers the size of houses tick as they cool. Someone chalked " ..
           "tallies on the gauges: how long each one held before the Boil.",
  camp   = "Lamp-oil, bedrolls and a stolen Assay Board ledger: the " ..
           "Lamplighters have made the old claims office their camp.",
  labs   = "Specimen cells line the corridor. Their grates still hum with " ..
           "current, and something behind them is awake.",
  gallery = "The pump gallery is flooded to the ceiling hooks. Shapes move " ..
            "under the warm, oily water.",
  core   = "The Heartstone hangs in its cage above the slag channels, " ..
           "beating like a slow, bright heart.",
  shaft  = "The Downshaft: past these stairs the Works ends and the old " ..
           "dungeon begins.",
}

function dce_sight(data, triggerable, triggerer, marker, ev)
  if not DCE.active() then return end
  local key = data.key
  local st = ST()
  st.seen = st.seen or { }
  if st.seen[key] then return end
  st.seen[key] = true
  if SIGHTS[key] then msg(SIGHTS[key], "plain") end
  if key == "core" then
    note("saw_core", "Your crawler has eyes on the Heartstone.", "Uplink")
    add_views(15, "the Heartstone")
    rival_moment("saw_core")
  elseif key == "shaft" then
    note("saw_shaft", "Your crawler found the Downshaft.", "Uplink")
  end
end

-- ---------------------------------------------------------------------------
-- Stations
-- ---------------------------------------------------------------------------

local S = { }

local function opt(k, label, note_text, off)
  return { k = k, label = label, note = note_text or "", off = off or false }
end

local function power_note()
  if ST().power then return nil end
  return "No power since the reactor was vented."
end

-- Sponsor uplink (arrival).
S.uplink = {
  title = "Sponsor uplink",
  text = function()
    local sp = SP()
    local co = SPONSORS[sp.rival or ""]
    return "A one-way line to your sponsors: you can talk, they can only " ..
           "send boxes and short notes." ..
           (co and (" Co-sponsor: " .. co .. ".") or "")
  end,
  opts = function()
    local sp, st = SP(), ST()
    local o = { }
    if sp.aid == "schematics" then
      o[#o + 1] = opt("map", "Download the schematics",
                      st.mapped and "Already downloaded." or
                      "Maps the whole Works and labels its controls.",
                      st.mapped)
    end
    if sp.aid == "beacon" then
      o[#o + 1] = opt("drop", "Call the supply drop",
                      st.dropped and "Already delivered." or
                      "A crate lands on the pad. Loud: it will draw attention.",
                      st.dropped)
    end
    local asked = st.ask and ("Asked for " .. st.ask .. ".") or nil
    o[#o + 1] = opt("ask_heal", "Ask for healing",
                    asked or "Your sponsor sees the request. Takes no time.")
    o[#o + 1] = opt("ask_tools", "Ask for tools",
                    asked or "Water, wire, anything that works the machines.")
    o[#o + 1] = opt("ask_fire", "Ask for firepower",
                    asked or "Something that hits harder.")
    o[#o + 1] = opt("report", "Report in",
                    "Tell your sponsor what you have found. Takes no time.")
    return o
  end,
  act = function(k)
    local sp, st = SP(), ST()
    if k == "map" and sp.aid == "schematics" and not st.mapped then
      st.mapped = true
      dce.map_level()
      msg("Schematics stream in. The Works' plan settles over your vision.")
      note("mapped", "Schematics delivered. The controls are labelled now.",
           "Uplink")
      return true
    elseif k == "drop" and sp.aid == "beacon" and not st.dropped then
      st.dropped = true
      local kit = {
        marrow = { "scale mail", "potion of heal wounds", "potion of might" },
        ysolde = { "robe ego:willpower", "potion of magic",
                   "potion of heal wounds" },
        pell   = { "wand of digging", "potion of heal wounds",
                   "scroll of blinking" },
        electrician = { "potion of resistance", "potion of heal wounds",
                        "scroll of blinking" },
        plumber = { "scale mail", "potion of heal wounds", "potion of might" },
        nurse = { "potion of heal wounds", "potion of heal wounds",
                  "scroll of fog" },
      }
      items_on("pad", kit[sp.bg or ""] or kit[sp.recruit or ""] or kit.marrow)
      local x, y = player_xy()
      dgn.noisy(18, x, y)
      fx("drop")
      msg("A crate slams down onto the drop pad and bursts its straps!",
          "warning")
      note("drop", "Supply drop delivered.", "Uplink")
      return true
    elseif k == "report" then
      note("report", DCE.summary(), "You")
      return false
    elseif k == "ask_heal" or k == "ask_tools" or k == "ask_fire" then
      st.ask = ({ ask_heal = "healing", ask_tools = "tools",
                  ask_fire = "firepower" })[k]
      note("ask", "Your crawler asks the sponsors for " .. st.ask .. ".",
           "You")
      return false
    end
    return false
  end,
}

function DCE.summary()
  local st = ST()
  local core = {
    sealed = "The Heartstone is still in the reactor.",
    primed = "The Heartstone is riding the cradle to the lift.",
    sent_board = "The Heartstone went up to the Assay Board.",
    sent_lamp = "The Heartstone went to the Lamplighters.",
    attuned = "The crawler bonded with the Heartstone.",
    vented = "The reactor is vented and cold.",
  }
  return core[st.core] or ""
end

-- Freight lift (near the arrival).
S.lift = {
  title = "Freight lift",
  text = function()
    local st = ST()
    if not st.power then return "The lift's motors are dead." end
    if st.core == "primed" then
      return "The cradle has arrived. The Heartstone glows through the slats."
    elseif st.core == "sent_board" or st.core == "sent_lamp" then
      return "The cage rattles somewhere far above."
    end
    return "An empty ore cradle hangs in the lift cage. The track runs " ..
           "toward the reactor."
  end,
  opts = function()
    local st, sp = ST(), SP()
    if st.core ~= "primed" then return { } end
    local att = crew_attitude()
    local o = {
      opt("board", "Send it up to the Assay Board",
          sp.rival == "board" and "Your co-sponsor wants this." or
          "The Board pays its debts, eventually.", not st.power),
      opt("lamp", "Send it to the Lamplighters' drop",
          att == "hostile" and "The crew would take it, but they want you dead." or
          sp.rival == "lamp" and "Your co-sponsor wants this." or
          "They pay in kind, at once.", not st.power),
    }
    return o
  end,
  act = function(k)
    local st, sp = ST(), SP()
    if st.core ~= "primed" or not st.power then return false end
    if k == "board" then
      st.core = "sent_board"
      items_on("lift", { "potion of heal wounds", "potion of heal wounds",
                          "scroll of enchant armour", "gold q:120" })
      msg("The cage shrieks upward. Minutes later it returns with a " ..
          "Board-sealed strongbox.", "good")
      fx("lift")
      note("sent_board", "The Heartstone reached the Assay Board.",
           "Assay Board", sp.rival == "board" and "good" or "warn")
      achieve("heartstone")
      if st.promise == "lamp" then
        set_crew("hostile")
        note("betrayed", "Orrin heard where the Heartstone went. " ..
             "The Lamplighters are coming for you.", "Lamplighters", "bad")
      end
    elseif k == "lamp" then
      st.core = "sent_lamp"
      items_on("lift", { "wand of flame", "potion of heal wounds",
                          "potion of haste", "gold q:60" })
      msg("A lamp flickers three times far above. The cage comes back " ..
          "packed with oilcloth bundles.", "good")
      fx("lift")
      local att = crew_attitude()
      if att ~= "gone" then set_crew("peaceful") end
      note("sent_lamp", "The Heartstone reached the Lamplighters.",
           "Lamplighters", sp.rival == "lamp" and "good" or "warn")
      achieve("heartstone")
    else
      return false
    end
    return true
  end,
}

-- Boiler hall pressure console.
S.boiler = {
  title = "Pressure console",
  text = function()
    if not ST().power then
      return "The gauges have fallen to zero. The boilers are cold."
    end
    return "Two manifold valves; the gauges sit in the red."
  end,
  opts = function()
    local st = ST()
    local known = knows("pressure")
    local cool = (st.valve_turn and st.turn - st.valve_turn < 12)
    local why = power_note() or (cool and "Pressure is still rebuilding.")
    return {
      opt("west", known and "Vent the west manifold (lift corridor)"
                        or "Valve 1 (label scorched)",
          known and ("Fills the corridor to the lift with steam." ..
                     (is_bg("plumber") and " You can open it quietly." or ""))
          or
          "Something rumbles behind the wall.", why and true or false),
      opt("east", known and "Vent the east manifold (camp corridor)"
                        or "Valve 2 (label scorched)",
          known and ("Fills the corridor to the Lamplighters' camp with steam." ..
                     (is_bg("plumber") and " You can open it quietly." or ""))
                or "Something rumbles behind the wall.", why and true or false),
      opt("log", "Read the pressure log", "Takes no time."),
    }
  end,
  act = function(k)
    local st = ST()
    if k == "log" then
      msg("The last entry, in a shaking hand: 'Core pressure past the " ..
          "stops. Venting by hand. If this is read, the Heartstone must " ..
          "come OUT or go COLD. Do not leave it as it is.'")
      st.read_pressure = true
      return false
    end
    if not st.power or (st.valve_turn and st.turn - st.valve_turn < 12) then
      return false
    end
    st.valve_turn = st.turn
    local zone = (k == "west") and "steam_w" or "steam_e"
    steam(zone, 12)
    local x, y = player_xy()
    -- A plumber cracks the valves open by hand, without the bang.
    if not is_bg("plumber") then dgn.noisy(12, x, y) end
    fx("steam")
    msg("Valves bang open. Somewhere nearby a corridor fills with " ..
        "scalding steam.", "warning")
    st.vented_valves = (st.vented_valves or 0) + 1
    return true
  end,
}

-- Pump gallery console. The arc breaker is the Works' own use of
-- conduction: it charges the gallery water (dce.conduct), so whoever stands
-- in it is jolted. A plumber can crank the pumps by hand and back-flow the
-- drains into the cable trench under the archive lock.
S.pump = {
  title = "Pump console",
  text = function()
    local st = ST()
    if st.gallery == "drained" then
      return "The pumps idle. The gallery floor steams as it dries."
    end
    if knows("pumps") then
      return "Bilge pumps, a back-flow valve to the lab drains, and an arc " ..
             "breaker someone taped over: it dumps current into the water."
    end
    return "Pump controls for the flooded gallery. A breaker marked " ..
           "'ARC — DO NOT' is taped over."
  end,
  opts = function()
    local st = ST()
    local why = power_note()
    local crank = is_bg("plumber")
    local o = {
      opt("drain", "Drain the gallery",
          st.gallery == "drained" and "Already drained." or
          ((why and crank) and "No power, but you can crank it by hand. " or "") ..
          "Opens the sunken passage to the Downshaft. Strands whatever " ..
          "swims there.", st.gallery == "drained" or (why ~= nil and not crank)),
      opt("arc", "Throw the arc breaker",
          knows("conduction") and
          ("Current runs through all the connected water: everyone standing " ..
           "in it is hit, you too if you are in it. Flying things and the " ..
           "eels are safe.") or
          "Electrifies the water in the gallery. Anyone standing in it is " ..
          "jolted, you included.",
          st.gallery == "drained" or why ~= nil),
    }
    if crank then
      o[#o + 1] = opt("backflow", "Back-flow the lab drains",
                      st.backflow and "Already done." or
                      "Floods the lab corridor and the cable trench under " ..
                      "the archive lock for a while.", st.backflow or false)
    end
    return o
  end,
  act = function(k)
    local st = ST()
    if k == "backflow" and is_bg("plumber") and not st.backflow then
      st.backflow = true
      local n = 0
      for _, p in ipairs(positions("trench")) do
        if dce.flood(p.x, p.y, 120) then n = n + 1 end
      end
      msg("You spin the back-flow valve. Somewhere east, drains gurgle and " ..
          "overflow.", "good")
      fx("drain")
      note("backflow", "Your crawler flooded the lab drains.", "Uplink")
      check_wet_devices()
      return true
    end
    if st.gallery == "drained" then return false end
    if k == "drain" then
      if not st.power and not is_bg("plumber") then return false end
      local n = 0
      for x = 1, 78 do
        for y = 1, 68 do
          local f = feat_at(x, y)
          if f == "deep_water" then
            dgn.terrain_changed(x, y, "shallow_water", false, false, false)
            n = n + 1
          end
        end
      end
      for _, p in ipairs(positions("sunken")) do
        dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
      end
      st.gallery = "drained"
      msg("The pumps roar. Water sheets away down grates you could not " ..
          "see, and a passage south of the gallery surfaces.", "good")
      fx("drain")
      note("drained", "The flooded gallery was drained.", "Uplink")
      add_views(15, "drain")
      return true
    elseif k == "arc" then
      if not st.power then return false end
      -- Into the gallery water next to the console.
      local p = station_pos("pump")
      local gx, gy
      for dx = -1, 1 do
        for dy = -1, 1 do
          if not gx and dce.is_water(p.x + dx, p.y + dy) then
            gx, gy = p.x + dx, p.y + dy
          end
        end
      end
      if gx then
        dce.conduct(gx, gy, crawl.roll_dice(3, 9), 60, 600, "the arc breaker",
                    true)
      end
      dgn.noisy(15, player_xy())
      fx("arc")
      msg("The breaker slams home. The water flashes white.", "warning")
      st.arcs = (st.arcs or 0) + 1
      return true
    end
    return false
  end,
}

-- Containment console.
S.cells = {
  title = "Containment console",
  text = function()
    local st = ST()
    if st.cells == "open" then return "Every cell indicator blinks red: OPEN." end
    return "Cell indicators: four specimens, one marked 'NOT A SPECIMEN — " ..
           "LAMPLIGHTER (captured trespassing)'."
  end,
  opts = function()
    local st = ST()
    local why = power_note()
    local o = { }
    if st.cells ~= "open" then
      o[#o + 1] = opt("open", "Open every cell",
                      "Releases the specimens. They attack anyone, " ..
                      "Lamplighters included.", why ~= nil)
      o[#o + 1] = opt("purge", "Purge the cells with gas",
                      st.purged and "Already purged." or
                      "Floods the cells with noxious gas.",
                      st.purged or why ~= nil)
    end
    if not st.captive and st.nell ~= "dead" then
      o[#o + 1] = opt("captive", is_bg("nurse") and
                      "Release and stabilise the captive" or
                      "Release the captive",
                      is_bg("nurse") and
                      "You can treat her dehydration: she will walk with you." or
                      "Opens only the Lamplighter's cell.", why ~= nil)
    end
    if is_bg("nurse") and not st.sedated and st.cells ~= "open" then
      o[#o + 1] = opt("sedate", "Sedate the ogre through the bars",
                      "A vet's dose from the lab cart. It will not fight " ..
                      "when the cells open.", why ~= nil)
    end
    return o
  end,
  act = function(k)
    local st = ST()
    if not st.power then return false end
    if k == "open" and st.cells ~= "open" then
      for _, p in ipairs(positions("grate")) do
        dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
      end
      dce.set_attitude("specimen", "neutral")
      if st.sedated then dce.set_attitude("specimen ogre", "peaceful") end
      st.cells = "open"
      st.cells_by = "crawler"
      local x, y = player_xy()
      dgn.noisy(16, x, y)
      fx("alarm")
      msg("Every grate drops into the floor at once. Something roars.",
          "warning")
      note("cells_open", "Your crawler opened the containment cells.",
           "Uplink", "warn")
      if not st.captive then k = "captive" else return true end
    end
    if k == "captive" and not st.captive then
      for _, p in ipairs(positions("captive")) do
        dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
      end
      local n = dce.set_attitude("Nell Cask", "friendly")
      if n > 0 then
        st.captive = true
        st.nell = "free"
        msg("Nell Cask stumbles out of her cell. \"Orrin will want to " ..
            "hear who let me out.\"", "good")
        if crew_attitude() == "hostile" and st.promise ~= "broken" then
          set_crew("peaceful")
          msg("Somewhere to the north-east, a whistle answers hers. The " ..
              "Lamplighters will hold their fire.", "good")
        end
        note("freed_nell", "Your crawler freed Nell Cask, a Lamplighter.",
             "Lamplighters", "good")
        achieve("liberator")
        rival_moment("freed_nell")
      end
      return true
    end
    if k == "sedate" and is_bg("nurse") and not st.sedated then
      st.sedated = true
      dce.set_attitude("specimen ogre", "peaceful")
      msg("You find the dart rifle on the lab cart and put the ogre to " ..
          "sleep. It will wake gentle.", "good")
      note("sedated", "Your crawler sedated the caged ogre.", "Uplink")
      add_views(20, "sedate")
      return true
    end
    if k == "purge" and not st.purged then
      for _, p in ipairs(positions("cell")) do
        dgn.place_cloud(p.x, p.y, "noxious fumes", 10)
        if crawl.coinflip() then
          dgn.place_cloud(p.x, p.y, "poison gas", 8)
        end
      end
      st.purged = true
      fx("steam")
      msg("Vents in the cell ceilings cough out yellow gas.", "warning")
      note("purged", "Your crawler gassed the specimen cells.", "Uplink")
      return true
    end
    return false
  end,
}

-- Arc-welding rig.
S.rig = {
  title = "Arc-welding rig",
  text = function()
    if ST().rig_used then return "The rig is burnt out." end
    return "A welding rig on a gantry, still wired to the reactor bus. " ..
           "It has one good charge left."
  end,
  opts = function()
    local st = ST()
    if st.rig_used then return { } end
    local why = (not st.rig_charged) and power_note() or nil
    local wpn = dce.weapon_name()
    if why and is_bg("electrician") then
      return {
        opt("hotwire", "Hot-wire the rig from the uplink battery",
            "Your trade. One charge, no reactor needed."),
      }
    end
    if why and knows("conduction") then
      why = why .. " A jolt of lightning would charge its capacitor."
    end
    return {
      opt("brand", "Arc-brand your weapon",
          wpn and ("Charges " .. wpn .. " with lightning (electrocution).")
              or "You are not wielding a weapon.",
          why ~= nil or wpn == nil),
      opt("plate", "Rivet plates onto your armour",
          "Adds two points of enchantment to your body armour.",
          why ~= nil),
    }
  end,
  act = function(k)
    local st = ST()
    if k == "hotwire" and is_bg("electrician") and not st.rig_charged then
      st.rig_charged = true
      msg("You strip two cables with your teeth and the rig coughs to life.",
          "good")
      fx("arc")
      return true
    end
    if st.rig_used or not (st.power or st.rig_charged) then return false end
    local got
    if k == "brand" then
      got = dce.brand_weapon("electrocution")
      if not got then
        msg("The arc spits and slides off. This weapon cannot take a brand.")
        return false
      end
      msg(got .. " crackles with captured lightning.", "good")
    elseif k == "plate" then
      got = dce.enchant_armour(2)
      if not got then
        msg("There is nothing here the rig can plate.")
        return false
      end
      msg("You rivet scrap plating onto " .. got .. ".", "good")
    else
      return false
    end
    st.rig_used = k
    fx("arc")
    note("rig_" .. k, "Your crawler used the arc rig: " .. got .. ".", "Uplink")
    return true
  end,
}

-- Archive door console.
local function open_archive(how)
  DCE.archive_how = how
  local st = ST()
  if st.archive == "open" then return end
  for _, p in ipairs(dgn.find_marker_positions_by_prop("dce_zone", "seal")) do
    dgn.terrain_changed(p.x, p.y, "closed_door", false, false, false)
  end
  st.archive = "open"
  st.archive_how = how
end
DCE.open_archive = open_archive

S.archive = {
  title = "Archive lock",
  text = function()
    if ST().archive == "open" then return "The archive's seals are open." end
    local t = "A sealed security door. The lock wants a Board warrant, a " ..
              "staff badge, or a great deal of patience."
    if knows("conduction") then
      t = t .. " Its junction box sits in the cable trench below: water " ..
          "or a jolt would short it, and the seals fail open."
    else
      t = t .. " A cable trench runs under it."
    end
    return t
  end,
  opts = function()
    local sp, st = SP(), ST()
    if st.archive == "open" then return { } end
    local o = { }
    if sp.patron == "board" or sp.aid == "warrant" or circ("permit") then
      o[#o + 1] = opt("warrant", "Enter your Board warrant code",
                      "Opens the seals quietly.")
    end
    if sp.recruit == "marrow" then
      o[#o + 1] = opt("badge", "Show Marrow's old stoker's badge",
                      "The lock still remembers her.")
    end
    if sp.recruit == "pell" then
      o[#o + 1] = opt("pick", "Pick the lock",
                      "Pell's trade. Quiet enough.")
    end
    if is_bg("electrician") then
      o[#o + 1] = opt("bypass", "Bypass the lock",
                      "Your trade: bridge the contacts. Quiet and safe.")
    end
    o[#o + 1] = opt("force", "Short the lock",
                    "Jolts you and sets off an alarm, but it opens.",
                    not st.power)
    return o
  end,
  act = function(k)
    local sp, st = SP(), ST()
    if st.archive == "open" then return false end
    if k == "warrant" and (sp.patron == "board" or sp.aid == "warrant"
                           or circ("permit")) then
      open_archive("warrant")
      msg("The lock reads the warrant and the seals slide back.", "good")
    elseif k == "badge" and sp.recruit == "marrow" then
      open_archive("badge")
      msg("\"Tench, M., stoker, second shift,\" the lock croaks, and opens.",
          "good")
    elseif k == "pick" and sp.recruit == "pell" then
      open_archive("pick")
      msg("A bent pin, a breath held, and the seals give.", "good")
    elseif k == "bypass" and is_bg("electrician") then
      open_archive("bypass")
      msg("You bridge two contacts with the tip of your knife. The seals " ..
          "slide back without a sound.", "good")
    elseif k == "force" and st.power then
      local x, y = player_xy()
      dce.shock(x, y, crawl.roll_dice(2, 6), "a shorted lock")
      dgn.noisy(25, x, y)
      fx("alarm")
      open_archive("force")
      msg("The lock bursts in a shower of sparks and an alarm bell starts " ..
          "to ring.", "warning")
    else
      return false
    end
    note("archive", "Your crawler opened the sealed archive.", "Uplink")
    return true
  end,
}

-- Instruction archive (inside).
local MANUALS = {
  { "fighting", "Fighting", "manual of fighting" },
  { "evo", "Evocations", "manual of evocations" },
  { "stealth", "Stealth", "manual of stealth" },
  { "spells", "Spellcasting", "manual of spellcasting" },
}

S.manuals = {
  title = "Instruction archive",
  text = function()
    return "Training manuals for Works staff, and the chief engineer's log."
  end,
  opts = function()
    local st = ST()
    local o = { }
    if not st.manual then
      for _, m in ipairs(MANUALS) do
        o[#o + 1] = opt(m[1], "Take the " .. m[2] .. " manual",
                        "Speeds training of " .. m[2] ..
                        ". The rest of the shelf is pulp.")
      end
    end
    o[#o + 1] = opt("log", "Read the chief engineer's log",
                    st.log and "You know the shutdown codes." or
                    "Takes a moment.")
    return o
  end,
  act = function(k)
    local st = ST()
    if k == "log" then
      if not st.log then
        st.log = true
        msg("The chief engineer's last entries give the shutdown codes, " ..
            "and a warning: venting without them drops every containment " ..
            "grate. Bonding with the Heartstone, she writes, 'cost Ames his " ..
            "hands and gave him lightning instead.'")
        note("log", "Your crawler found the chief engineer's log.", "Uplink")
        return true
      end
      return false
    end
    if st.manual then return false end
    for _, m in ipairs(MANUALS) do
      if m[1] == k then
        local x, y = player_xy()
        dgn.create_item(x, y, m[3])
        st.manual = m[1]
        msg("You pull the " .. m[2] .. " manual from the shelf; the rest " ..
            "crumble.", "good")
        note("manual", "Your crawler took the " .. m[2] .. " manual.")
        return true
      end
    end
    return false
  end,
}

-- The Lamplighters' broker table.
S.broker = {
  title = "Broker's table",
  text = function()
    local att = crew_attitude()
    if att == "gone" then
      return "An empty camp. The Lamplighters' strongbox sits under the table."
    elseif att == "hostile" then
      return "Orrin Lisk's ledger lies open. Nobody here is in a trading mood."
    end
    return "Orrin Lisk keeps the crew's ledger here. \"Talk, crawler.\""
  end,
  opts = function()
    local st, sp = ST(), SP()
    local att = crew_attitude()
    if att == "gone" then
      if st.strongbox then return { } end
      return { opt("loot", "Break open the strongbox", "Their pay chest.") }
    end
    if att == "hostile" then return { } end
    local o = {
      opt("ask", "Ask about the Works", "Takes no time."),
    }
    if not st.promise then
      o[#o + 1] = opt("promise", "Promise them the Heartstone",
                      "They will hire on with you. Break it and they will " ..
                      "know.")
    end
    if not st.hired and (st.promise == "lamp" or st.captive
                         or sp.patron == "lamp") then
      o[#o + 1] = opt("hire", "Take a Lamplighter along",
                      "One of the crew follows you.")
    end
    return o
  end,
  act = function(k)
    local st = ST()
    local att = crew_attitude()
    if k == "ask" then
      msg("\"Gallery drains from the pump wall, if the reactor's still hot. " ..
          "The labs hold an ogre the Board was going to sell. And the " ..
          "Heartstone?\" Orrin taps the ledger. \"Out, or cold. Anything " ..
          "else and it takes the river with it.\"")
      st.asked = true
      return false
    elseif k == "promise" and att ~= "hostile" then
      st.promise = "lamp"
      note("promise", "Your crawler promised the Heartstone to the " ..
           "Lamplighters.", "Lamplighters")
      msg("Orrin spits in his palm and holds it out. You shake.", "good")
      return true
    elseif k == "hire" and not st.hired and att ~= "hostile" then
      -- One named crew member becomes an ally.
      local n = dce.set_attitude("Lamplighter cutter", "friendly")
      if n == 0 then n = dce.set_attitude("Lamplighter", "friendly") end
      if n > 0 then
        st.hired = true
        msg("A Lamplighter shoulders a pack and falls in beside you.", "good")
        note("hired", "A Lamplighter joined your crawler.", "Lamplighters")
        return true
      end
      return false
    elseif k == "loot" and att == "gone" and not st.strongbox then
      st.strongbox = true
      local x, y = player_xy()
      dgn.create_item(x, y, "gold q:90")
      dgn.create_item(x, y, "potion of heal wounds")
      dgn.create_item(x, y, "wand of paralysis")
      msg("The strongbox holds a season's takings.", "good")
      note("strongbox", "Your crawler looted the Lamplighters' strongbox.",
           "Lamplighters", "bad")
      return true
    end
    return false
  end,
}

-- The Heartstone reactor.
S.core = {
  title = "The Heartstone",
  text = function()
    local st = ST()
    local t = {
      sealed = "A fist of red-gold crystal in a cage of copper, " ..
               "pulsing. The whole Works hums in time with it.",
      primed = "The cage is empty; the cradle track still sings.",
      sent_board = "The cage is empty.",
      sent_lamp = "The cage is empty.",
      attuned = "The cage is empty, and you can feel why.",
      vented = "The reactor is cold. Frost creeps over the copper.",
    }
    return t[st.core] or ""
  end,
  opts = function()
    local st = ST()
    if st.core ~= "sealed" then return { } end
    local known = st.log or st.read_pressure or knows_layout()
                  or knows("medicine")
    return {
      opt("prime", "Prime it for the lift",
          "Sends it along the cradle track to the freight lift. The Works " ..
          "turns unstable until it leaves."),
      opt("attune_regen", "Bond with it: blood",
          (known and "Lightning in your veins, fast healing, heavy " ..
           "magical contamination." or "What does it do to a person?")),
      opt("attune_robust", "Bond with it: frame",
          (known and "Lightning in your veins, a tougher body, heavy " ..
           "magical contamination." or "What does it do to a person?")),
      opt("vent", "Vent the reactor",
          st.log and "With the shutdown codes: cold, safe, final." or
          "Cold and final. Without the shutdown codes the containment " ..
          "grates drop too."),
    }
  end,
  act = function(k)
    local st, sp = ST(), SP()
    if st.core ~= "sealed" then return false end
    if k == "prime" then
      st.core = "primed"
      st.unstable = 0
      core_tile("dngn_mystic_cage")
      fx("shake")
      msg("The cage opens. The Heartstone drops into the ore cradle and " ..
          "rattles away along the overhead track toward the lift. The " ..
          "Works groans.", "warning")
      note("primed", "The Heartstone is on its way to the freight lift.",
           "Uplink", "warn")
      add_views(30, "primed")
      rival_moment("primed")
      return true
    elseif k == "attune_regen" or k == "attune_robust" then
      st.core = "attuned"
      core_tile("dngn_mystic_cage")
      you.mutate("electricity resistance", "the Heartstone", false, true)
      you.mutate(k == "attune_regen" and "regeneration" or "robust",
                 "the Heartstone", false, true)
      dce.contaminate(5000)
      you.gain_exp(500)
      fx("attune")
      msg("You close your hand around the Heartstone. It goes into you " ..
          "like a breath.", "mutation")
      note("attuned", "Your crawler bonded with the Heartstone. Nobody " ..
           "gets paid for this.", "Uplink", "bad")
      achieve("bonded")
      return true
    elseif k == "vent" then
      st.core = "vented"
      st.power = false
      core_tile("icy_conduit")
      open_archive("power")
      if not st.log and st.cells ~= "open" then
        for _, p in ipairs(positions("grate")) do
          dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
        end
        for _, p in ipairs(positions("captive")) do
          dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
        end
        dce.set_attitude("specimen", "neutral")
        if st.sedated then dce.set_attitude("specimen ogre", "peaceful") end
        st.cells = "open"
        st.cells_by = "crawler"
        msg("With the power gone, every containment grate drops.", "warning")
      end
      fx("vent")
      msg("You haul the vent wheel round. The Heartstone dims to ember, " ..
          "then to nothing. Every machine in the Works runs down.", "warning")
      note("vented", "Your crawler vented the reactor. The river is safe.",
           "Quay petitioners", sp.rival == "quay" and "good" or "warn")
      achieve("blackout")
      return true
    end
    return false
  end,
}

-- A fallen crawler's cache (sponsor's earlier run that died here).
S.memorial = {
  title = "A crawler's cache",
  text = function()
    return "A pack wedged behind a pipe, tagged with your sponsor's mark: " ..
           (SP().memorial or "someone") .. "'s."
  end,
  opts = function()
    if ST().memorial_taken then return { } end
    return { opt("take", "Take what they left", "For the next one.") }
  end,
  act = function(k)
    local st = ST()
    if st.memorial_taken then return false end
    st.memorial_taken = true
    local x, y = player_xy()
    dgn.create_item(x, y, "potion of heal wounds")
    dgn.create_item(x, y, "scroll of teleportation")
    dgn.create_item(x, y, "potion of might")
    msg("You take " .. (SP().memorial or "their") .. "'s supplies. " ..
        "Somebody should carry them out.", "good")
    note("memorial", "Your crawler recovered " .. (SP().memorial or "a") ..
         "'s cache.", "You")
    return true
  end,
}

DCE.STATIONS = S

-- ---------------------------------------------------------------------------
-- Interface (called from dce.cc)
-- ---------------------------------------------------------------------------

local function eval(f) if type(f) == "function" then return f() end return f end

function dce_ui(near)
  if not dgn.persist.dce then return "" end
  local d = D()
  local st = d.st
  if DCE.active() and not in_kettleworks() and you.depth() > 1 then
    st.left = true
  end
  local out = { }
  if DCE.active() then
    local att, crew = crew_attitude()
    if in_kettleworks() then st.crew = att st.crew_n = crew end
    out.run = {
      patron = d.sp.patron, recruit = d.sp.recruit, aid = d.sp.aid,
      core = st.core, power = st.power, gallery = st.gallery,
      cells = st.cells, archive = st.archive, captive = st.captive or false,
      promise = st.promise or "", rig = st.rig_used or "",
      manual = st.manual or "", log = st.log or false,
      crew = st.crew or "", left = st.left or false,
      mapped = st.mapped or false, here = in_kettleworks(),
      objective = DCE.objective(),
      -- Milestone 05: sponsorship and deeds.
      crawler = d.sp.crawler or "", bg = d.sp.bg or "", title = dce.title(),
      rival = d.sp.rival or "", note = d.sp.note or "",
      views = st.views or 0, views0 = st.views0 or 0,
      tokens = st.tokens or 0, boxes_sent = st.boxes_sent or 0,
      exceptional = st.exceptional or "", ask = st.ask or "",
      nell = st.nell or "", nell_blame = st.nell_blame or "",
      crew_dead = st.crew_dead or 0, crew_killed = st.crew_killed or 0,
      cells_by = st.cells_by or "", escort = st.escort or "",
      archive_how = st.archive_how or "", sedated = st.sedated or false,
      backflow = st.backflow or false, rig_charged = st.rig_charged or false,
      kills = (st.deeds or { }).kills or 0,
      conduct_kills = (st.deeds or { }).conduct_kills or 0,
      best_chain = (st.deeds or { }).best_chain or 0,
      big = (st.deeds or { }).big or 0,
      hazard = st.pending and (st.pending.kind .. "@" .. st.pending.x .. "," ..
                               st.pending.y) or "",
      -- The crawler's cell and the uplink's (tests walk the vault map by
      -- them: the uplink fixes where the vault lies on the level).
      at = (function() local x, y = player_xy() return x .. "," .. y end)(),
      uplink_at = (function()
        local u = station_pos("uplink")
        return u and (u.x .. "," .. u.y) or ""
      end)(),
      -- The warned cell relative to the crawler (interface and tests).
      hazard_d = st.pending and ((st.pending.x - ({ player_xy() })[1]) .. "," ..
                                 (st.pending.y - ({ player_xy() })[2])) or "",
      -- Every cell of the announced burst, relative to the crawler.
      hazard_cells = (function()
        if not (st.pending and st.pending.cells) then return "" end
        local px, py = player_xy()
        local parts = { }
        for _, c in ipairs(st.pending.cells) do
          parts[#parts + 1] = (c.x - px) .. "," .. (c.y - py)
        end
        return table.concat(parts, ";")
      end)(),
    }
    local ach = { __array = true }
    for id, _ in pairs(st.ach or { }) do ach[#ach + 1] = id end
    table.sort(ach)
    out.run.ach = ach
    out.boxes = (st.tokens or 0) > 0 and DCE.box_offers() or { __array = true }
    local ev = { __array = true }
    for i, e in ipairs(d.ev) do ev[i] = e end
    out.events = ev
  end
  local stations = { __array = true }
  if near and near ~= "" and in_kettleworks() then
    for entry in string.gmatch(near, "[^;]+") do
      local id, x, y = string.match(entry, "([%w_]+)@(%d+),(%d+)")
      local s = S[id]
      if s then
        local opts = { __array = true }
        for _, o in ipairs(s.opts()) do opts[#opts + 1] = o end
        stations[#stations + 1] = { id = id, x = tonumber(x), y = tonumber(y),
                                    title = eval(s.title),
                                    text = eval(s.text), opts = opts }
      end
    end
  end
  out.stations = stations
  return to_json(out)
end

function DCE.objective()
  local st, sp = ST(), SP()
  if st.left then return "Beyond the Works." end
  if st.core == "sealed" then
    if sp.patron == "quay" then return "Find the reactor and vent it." end
    if sp.bg then return "The Heartstone is in the reactor hall." end
    return "Find the Heartstone in the reactor hall."
  elseif st.core == "primed" then
    return "Reach the freight lift and send the Heartstone up."
  end
  return "Take the Downshaft stairs, or leave by the way you came."
end

function dce_act(id, k, x, y)
  local s = S[id]
  if not s or not DCE.active() then return end
  -- Disabled options do nothing.
  for _, o in ipairs(s.opts()) do
    if o.k == k then
      if o.off then return end
      if s.act(k) then dce.take_turn() end
      return
    end
  end
end

-- ---------------------------------------------------------------------------
-- Earth background at character creation (dce.cc dce_give_background, called
-- from the new-game code before the job's kit). Returns true if it applied.
-- ---------------------------------------------------------------------------

function dce_give_background(raw)
  local sp = parse_terms(raw)
  local b = BACKGROUNDS[sp.bg or ""]
  if not b then return false end
  dce.set_stats(b.stats[1], b.stats[2], b.stats[3])
  for name, level in pairs(b.skills) do dce.set_skill(name, level) end
  for _, spec in ipairs(b.kit) do dce.give(spec) end
  for c in string.gmatch(sp.circ or "", "[^,]+") do
    local cc = CIRCUMSTANCES[c]
    if cc and cc.item then dce.give(cc.item) end
  end
  if b.knows.medicine then dce.know_all("potion") end
  dce.set_title(b.title)
  return true
end

-- The background's title, restored on every load (not in the save).
function dce_title()
  local d = dgn.persist.dce
  if not d or not d.sp then return "" end
  local b = BACKGROUNDS[d.sp.bg or ""]
  return b and b.title or ""
end
