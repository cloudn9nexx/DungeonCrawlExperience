------------------------------------------------------------------------------
-- dce.lua: Dungeon Crawl Experience, Milestone 04 — the Kettleworks.
--
-- Sponsor choices arrive from the browser (dce.cc, DCE_SPONSOR) and live in
-- dgn.persist.dce with the run's state, so they are saved with the game.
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

function dce_new_game(raw)
  local d = { sp = { }, ev = { },
              st = { core = "sealed", power = true, gallery = "flooded",
                     cells = "locked", archive = "sealed", turn = 0 } }
  for k, v in string.gmatch(raw or "", "([%w_]+)=([^;]*)") do
    d.sp[k] = v
  end
  if not d.sp.patron then
    -- A game started without the sponsor phase (tests, imported saves).
    d.sp.none = true
  end
  dgn.persist.dce = d
end

function DCE.active()
  return dgn.persist.dce and not dgn.persist.dce.sp.none
end

-- Asked by the level builder (dungeon.cc) when it makes D:1.
function dce_sponsored()
  return DCE.active() and true or false
end

local PATRONS = {
  board = "the Assay Board",
  lamp  = "the Lamplighters",
  quay  = "the Quay petitioners",
}

local RECRUITS = {
  marrow = "Marrow Tench",
  ysolde = "Ysolde Vane",
  pell   = "Pell Okoro",
}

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

local function knows_layout()
  -- Schematics, or Marrow's years as a stoker.
  return SP().aid == "schematics" or SP().recruit == "marrow"
         or ST().mapped or ST().log
end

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
-- Generation-time choices (called from kettleworks.des)
-- ---------------------------------------------------------------------------

-- How the Lamplighter crew receives this crawler.
function DCE.crew_start()
  local sp = SP()
  if sp.lamp == "hostile" and sp.patron ~= "lamp" then return "hostile" end
  if sp.patron == "lamp" or sp.recruit == "pell" or sp.lamp == "friendly" then
    return "peaceful"
  end
  return "hostile"
end

function DCE.has_escort() return SP().aid == "escort" end
function DCE.memorial() return SP().memorial end

-- ---------------------------------------------------------------------------
-- Instability: after the Heartstone is primed, the Works shakes itself apart
-- until it leaves by the lift (or the reactor is vented).
-- ---------------------------------------------------------------------------

function dce_tick(data, triggerable, triggerer, marker, ev)
  if not DCE.active() then return end
  local st = ST()
  st.turn = (st.turn or 0) + 1
  if st.core ~= "primed" or not in_kettleworks() then return end
  st.unstable = (st.unstable or 0) + 1
  if crawl.one_chance_in(5) then
    local x, y = player_xy()
    local dx, dy = crawl.random_range(-5, 5), crawl.random_range(-5, 5)
    local cx, cy = x + dx, y + dy
    if (dx ~= 0 or dy ~= 0) and dgn.in_bounds(cx, cy)
       and dgn.is_passable(cx, cy) then
      local burst = crawl.coinflip() and "steam" or "sparks"
      dgn.apply_area_cloud(cx, cy, 6, 14, 1, 3, burst, "", -1)
      if burst == "steam" then
        msg("A seam in the pipework bursts and sprays scalding steam!", "warning")
      else
        msg("Loose cables lash the floor with sparks!", "warning")
      end
      fx("shake")
    end
  end
  if st.unstable == 40 then
    note("unstable", "The Works is tearing itself apart. Get the Heartstone out.",
         "Uplink", "warn")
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
    local who = PATRONS[sp.patron] or "nobody"
    local goals = {
      board = "Contract: deliver the Heartstone to the Assay Board by freight lift.",
      lamp  = "Deal: get the Heartstone to the Lamplighters' drop.",
      quay  = "Petition: shut the reactor down before the Boil poisons the river.",
    }
    return (goals[sp.patron] or "No contract.") ..
           " Your backer is listening for " .. who .. "."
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
    o[#o + 1] = opt("report", "Report in",
                    "Tell your backer what you have found. Takes no time.")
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
      }
      items_on("pad", kit[sp.recruit] or kit.marrow)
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
          sp.patron == "board" and "Your contract." or
          "The Board pays its debts, eventually.", not st.power),
      opt("lamp", "Send it to the Lamplighters' drop",
          att == "hostile" and "The crew would take it, but they want you dead." or
          sp.patron == "lamp" and "Your deal." or "They pay in kind, at once.",
          not st.power),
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
           "Assay Board", sp.patron == "board" and "good" or "warn")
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
           "Lamplighters", sp.patron == "lamp" and "good" or "warn")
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
    local known = knows_layout()
    local cool = (st.valve_turn and st.turn - st.valve_turn < 12)
    local why = power_note() or (cool and "Pressure is still rebuilding.")
    return {
      opt("west", known and "Vent the west manifold (lift corridor)"
                        or "Valve 1 (label scorched)",
          known and "Fills the corridor to the lift with steam." or
          "Something rumbles behind the wall.", why and true or false),
      opt("east", known and "Vent the east manifold (camp corridor)"
                        or "Valve 2 (label scorched)",
          known and "Fills the corridor to the Lamplighters' camp with steam."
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
    dgn.noisy(12, x, y)
    fx("steam")
    msg("Valves bang open. Somewhere nearby a corridor fills with " ..
        "scalding steam.", "warning")
    st.vented_valves = (st.vented_valves or 0) + 1
    return true
  end,
}

-- Pump gallery console.
S.pump = {
  title = "Pump console",
  text = function()
    local st = ST()
    if st.gallery == "drained" then
      return "The pumps idle. The gallery floor steams as it dries."
    end
    return "Pump controls for the flooded gallery. A breaker marked " ..
           "'ARC — DO NOT' is taped over."
  end,
  opts = function()
    local st = ST()
    local why = power_note()
    return {
      opt("drain", "Drain the gallery",
          st.gallery == "drained" and "Already drained." or
          "Opens the sunken passage to the Downshaft. Strands whatever " ..
          "swims there.", st.gallery == "drained" or why ~= nil),
      opt("arc", "Throw the arc breaker",
          "Electrifies all water in the gallery. Anyone standing in it is " ..
          "jolted, you included. " ..
          (knows_layout() and "Eels shrug it off." or ""),
          st.gallery == "drained" or why ~= nil),
    }
  end,
  act = function(k)
    local st = ST()
    if not st.power or st.gallery == "drained" then return false end
    if k == "drain" then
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
      return true
    elseif k == "arc" then
      local hits = 0
      for x = 1, 78 do
        for y = 1, 68 do
          local f = feat_at(x, y)
          if f == "deep_water" or f == "shallow_water" then
            if dce.shock(x, y, crawl.roll_dice(3, 9), "the arc breaker") > 0 then
              hits = hits + 1
            end
          end
        end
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
    if not st.captive then
      o[#o + 1] = opt("captive", "Release the captive",
                      "Opens only the Lamplighter's cell.", why ~= nil)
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
      st.cells = "open"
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
      st.captive = true
      local n = dce.set_attitude("Nell Cask", "friendly")
      if n > 0 then
        msg("Nell Cask stumbles out of her cell. \"Orrin will want to " ..
            "hear who let me out.\"", "good")
        if crew_attitude() == "hostile" and st.promise ~= "broken" then
          set_crew("peaceful")
          msg("Somewhere to the north-east, a whistle answers hers. The " ..
              "Lamplighters will hold their fire.", "good")
        end
        note("freed_nell", "Your crawler freed Nell Cask, a Lamplighter.",
             "Lamplighters", "good")
      end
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
    local why = power_note()
    local wpn = dce.weapon_name()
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
    if st.rig_used or not st.power then return false end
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
  local st = ST()
  if st.archive == "open" then return end
  for _, p in ipairs(dgn.find_marker_positions_by_prop("dce_zone", "seal")) do
    dgn.terrain_changed(p.x, p.y, "closed_door", false, false, false)
  end
  st.archive = "open"
  st.archive_how = how
end

S.archive = {
  title = "Archive lock",
  text = function()
    if ST().archive == "open" then return "The archive's seals are open." end
    return "A sealed security door. The lock wants a Board warrant, a " ..
           "staff badge, or a great deal of patience."
  end,
  opts = function()
    local sp, st = SP(), ST()
    if st.archive == "open" then return { } end
    local o = { }
    if sp.patron == "board" or sp.aid == "warrant" then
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
    o[#o + 1] = opt("force", "Short the lock",
                    "Jolts you and sets off an alarm, but it opens.",
                    not st.power)
    return o
  end,
  act = function(k)
    local sp, st = SP(), ST()
    if st.archive == "open" then return false end
    if k == "warrant" and (sp.patron == "board" or sp.aid == "warrant") then
      open_archive("warrant")
      msg("The lock reads the warrant and the seals slide back.", "good")
    elseif k == "badge" and sp.recruit == "marrow" then
      open_archive("badge")
      msg("\"Tench, M., stoker, second shift,\" the lock croaks, and opens.",
          "good")
    elseif k == "pick" and sp.recruit == "pell" then
      open_archive("pick")
      msg("A bent pin, a breath held, and the seals give.", "good")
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
      fx("shake")
      msg("The cage opens. The Heartstone drops into the ore cradle and " ..
          "rattles away along the overhead track toward the lift. The " ..
          "Works groans.", "warning")
      note("primed", "The Heartstone is on its way to the freight lift.",
           "Uplink", "warn")
      return true
    elseif k == "attune_regen" or k == "attune_robust" then
      st.core = "attuned"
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
      return true
    elseif k == "vent" then
      st.core = "vented"
      st.power = false
      open_archive("power")
      if not st.log and st.cells ~= "open" then
        for _, p in ipairs(positions("grate")) do
          dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
        end
        for _, p in ipairs(positions("captive")) do
          dgn.terrain_changed(p.x, p.y, "floor", false, false, false)
        end
        dce.set_attitude("specimen", "neutral")
        st.cells = "open"
        msg("With the power gone, every containment grate drops.", "warning")
      end
      fx("vent")
      msg("You haul the vent wheel round. The Heartstone dims to ember, " ..
          "then to nothing. Every machine in the Works runs down.", "warning")
      note("vented", "Your crawler vented the reactor. The river is safe.",
           "Quay petitioners", sp.patron == "quay" and "good" or "warn")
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
    }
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
