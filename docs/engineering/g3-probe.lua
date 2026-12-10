-- Recovered from session_01RUBrZcqmU1RXbZkKoUhzd6 (G3); written for M05 branch 0a42fce; not run here.
-- G3 investigation probe (temporary, not committed): what M05's deed hook
-- (mon-death.cc -> dce_monster_died -> dce_on_kill) reports and credits for
-- real engine kills by different agents.
--   ./crawl -script g3-probe.lua [seed]

local args = script.simple_args()
local seed = tonumber(args[1] or "1")

local log = { }
local orig = dce_on_kill
dce_on_kill = function(name, hd, by, killer, att, mname, summoned)
  log[#log + 1] = { name = name, hd = hd, by = by, killer = killer,
                    att = att, summoned = summoned }
  return orig(name, hd, by, killer, att, mname, summoned)
end

debug.reset_rng(seed)
dgn.reset_level()
debug.reset_player_data()
debug.dungeon_setup()
dce_new_game("crawler=p;bg=electrician;views=0")
debug.goto_place("D:2")
debug.generate_level()
debug.dismiss_monsters()
you.set_xl(1, false)

-- An open 7x7 dry area.
local function open_spot()
  local mx, my = dgn.max_bounds()
  for y = 5, my - 6 do
    for x = 5, mx - 6 do
      local ok = true
      for dy = -3, 3 do
        for dx = -3, 3 do
          local f = dgn.feature_name(dgn.grid(x + dx, y + dy))
          if f ~= "floor" or dgn.mons_at(x + dx, y + dy) then ok = false end
        end
      end
      if ok then return x, y end
    end
  end
end
local cx, cy = open_spot()
assert(cx, "no open area")
you.moveto(cx, cy)

local function st() return dgn.persist.dce.st end
local function clear()
  debug.dismiss_monsters()
  log = { }
end
local function mk(x, y, spec)
  local m = dgn.create_monster(x, y, spec)
  assert(m, "could not place " .. spec)
  return m
end
local function row(case)
  local e = log[#log]
  local s = st()
  if not e then
    print(string.format("%-44s hook not called", case))
    return
  end
  print(string.format("%-44s by=%-7s killer=%-18s att=%-8s summoned=%-5s kills=%d views=%d",
        case, e.by, e.killer, e.att, tostring(e.summoned),
        s.deeds.kills or 0, s.views or 0))
end

-- 1. The player kills a hostile rat with a bolt.
clear()
local t = mk(cx + 2, cy, "rat")
t.set_hp(1)
dce.test_bolt(cx + 2, cy, 30)
row("1 player bolt -> hostile rat")

-- 2. A charmed goblin kills a hostile rat.
clear()
local g = mk(cx + 1, cy + 1, "goblin")
g.add_ench("charm", 0, 500)
t = mk(cx + 2, cy + 1, "rat")
t.set_hp(1)
t.add_ench("paralysis", 0, 50)
for _ = 1, 6 do
  if not dgn.mons_at(cx + 2, cy + 1) then break end
  g.handle_behaviour()
  g.run_ai()
end
row("2 charmed goblin -> hostile rat")

-- 3. A friendly summoned wolf kills a hostile rat.
clear()
local w = mk(cx - 1, cy, "wolf att:friendly sum:summon_small_mammal dur:3")
t = mk(cx - 2, cy, "rat")
t.set_hp(1)
t.add_ench("paralysis", 0, 50)
for _ = 1, 6 do
  if not dgn.mons_at(cx - 2, cy) then break end
  w.handle_behaviour()
  w.run_ai()
end
row("3 friendly summon -> hostile rat")

-- 4. The player kills a hostile summoned rat.
clear()
t = mk(cx + 2, cy, "rat sum:summon_small_mammal dur:3")
t.set_hp(1)
dce.test_bolt(cx + 2, cy, 30)
row("4 player bolt -> hostile summoned rat")

-- 5. The player kills their own charmed goblin.
clear()
g = mk(cx + 2, cy, "goblin")
g.add_ench("charm", 0, 500)
g.set_hp(1)
dce.test_bolt(cx + 2, cy, 30)
row("5 player bolt -> own charmed goblin")

-- 6. A paralysed ogre at 1 HP (no real danger) killed by the player.
clear()
t = mk(cx + 2, cy, "ogre")
t.add_ench("paralysis", 0, 50)
t.set_hp(1)
dce.test_bolt(cx + 2, cy, 30)
row("6 player bolt -> helpless 1-HP ogre")
local ach = { }
for k in pairs(st().ach or { }) do ach[#ach + 1] = k end
table.sort(ach)
print("   achievements so far: " .. table.concat(ach, ","))
print("   exceptional: " .. tostring(st().exceptional))

-- 7. Repetition: twenty hostile rats, one at a time.
local v0, k0 = st().views, st().deeds.kills
for i = 1, 20 do
  clear()
  t = mk(cx + 2, cy, "rat")
  t.set_hp(1)
  dce.test_bolt(cx + 2, cy, 30)
end
print(string.format("7 twenty rats: +%d kills, +%d views, tokens=%d",
      st().deeds.kills - k0, st().views - v0, st().tokens or 0))

-- 8. A hostile monster kills another hostile monster (no player role).
clear()
local o = mk(cx + 1, cy - 1, "orc")
t = mk(cx + 2, cy - 1, "rat att:friendly")
t.set_hp(1)
t.add_ench("paralysis", 0, 50)
for _ = 1, 6 do
  if not dgn.mons_at(cx + 2, cy - 1) then break end
  o.handle_behaviour()
  o.run_ai()
end
row("8 hostile orc -> player's friendly rat")
print("done")
