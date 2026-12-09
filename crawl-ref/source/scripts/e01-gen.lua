-- Experiment E01 generation check (Milestone 02).
--   ./crawl -script e01-gen.lua [first_seed] [count]
-- For each seed: builds Temple, D:1, D:2, D:3 as a seeded game would and
-- checks the e01_opportunity vault on D:3: placed once, the resource and the
-- consumable exist, the resource sits in the back room (variant A: next to
-- the gold) or the alcove (variant B: no item next to it), the guard and hall
-- leader exist. Prints one line per seed and a summary; exits nonzero (via
-- error) on any failure.

crawl_require('dlua/explorer.lua')

local args = script.simple_args()
local first = tonumber(args[1] or "1")
local count = tonumber(args[2] or "50")

local leaders = { gnolls = "gnoll sergeant", orcs = "orc warrior",
                  kobolds = "kobold brigand", beasts = "hound" }

local function find_items(pred)
  local found = {}
  local gxm, gym = dgn.max_bounds()
  for p in iter.rect_iterator(dgn.point(1, 1), dgn.point(gxm - 2, gym - 2)) do
    for _, it in ipairs(dgn.items_at(p.x, p.y)) do
      if pred(it) then found[#found + 1] = { p = p, it = it } end
    end
  end
  return found
end

local function find_mons(name)
  local found = {}
  local gxm, gym = dgn.max_bounds()
  for p in iter.rect_iterator(dgn.point(1, 1), dgn.point(gxm - 2, gym - 2)) do
    local m = dgn.mons_at(p.x, p.y)
    if m and m.name == name then found[#found + 1] = p end
  end
  return found
end

local function dist(a, b)
  return math.max(math.abs(a.x - b.x), math.abs(a.y - b.y))
end

local tally = { A = 0, B = 0 }
local resources, themes, traps, guards = {}, {}, {}, {}
local failures = 0

for seed = first, first + count - 1 do
  debug.reset_rng(seed)
  dgn.reset_level()
  debug.reset_player_data()
  debug.dungeon_setup()
  wiz.identify_all_items()
  for _, lvl in ipairs({ "Temple", "D:1", "D:2", "D:3" }) do
    debug.goto_place(lvl)
    debug.generate_level()
  end
  wiz.identify_all_items()

  local problems = {}
  local vaults = debug.vault_names()
  if not string.find(vaults, "e01_opportunity", 1, true) then
    problems[#problems + 1] = "vault missing"
  end
  local e = dgn.persist.e01
  if not e then
    problems[#problems + 1] = "no persist record"
    e = {}
  end

  local res = find_items(function (it)
    return e.resource and string.find(it.name(), e.resource, 1, true)
  end)
  local con = find_items(function (it)
    return e.consumable
           and string.find(it.name(), e.consumable:gsub("^(%a+) of", "%1s? of"))
  end)
  local where = "?"
  if #res ~= 1 then
    problems[#problems + 1] = "resource count " .. #res
  else
    local golds = find_items(function (it) return it.class(true) == "gold" end)
    local near = 0
    for _, g in ipairs(golds) do
      if dist(g.p, res[1].p) <= 1 then near = near + 1 end
    end
    where = near > 0 and "back" or "alcove"
    local expect = e.variant == "A" and "back" or "alcove"
    if where ~= expect then
      problems[#problems + 1] = "resource in " .. where .. " for variant "
                                .. tostring(e.variant)
    end
  end
  if #con < 1 then problems[#problems + 1] = "consumable missing" end
  if e.guard and #find_mons(e.guard) < 1 then
    problems[#problems + 1] = "guard missing"
  end
  if e.theme and #find_mons(leaders[e.theme]) < 1 then
    problems[#problems + 1] = "leader missing"
  end

  if e.variant then tally[e.variant] = tally[e.variant] + 1 end
  for k, t in pairs({ [e.resource or "?"] = resources, [e.theme or "?"] = themes,
                      [e.trap or "?"] = traps, [e.guard or "?"] = guards }) do
    t[k] = (t[k] or 0) + 1
  end

  local line = string.format("seed %d: variant %s resource=%s (%s) "
                             .. "consumable=%s theme=%s guard=%s trap=%s",
                             seed, tostring(e.variant), tostring(e.resource),
                             where, tostring(e.consumable), tostring(e.theme),
                             tostring(e.guard), tostring(e.trap))
  if #problems > 0 then
    failures = failures + 1
    line = line .. "  FAIL: " .. table.concat(problems, "; ")
  end
  crawl.stderr(line)
end

local function fmt(t)
  local keys = {}
  for k in pairs(t) do keys[#keys + 1] = k end
  table.sort(keys)
  return table.concat(util.map(function (k) return k .. "=" .. t[k] end, keys),
                      ", ")
end
crawl.stderr(string.format("SUMMARY seeds=%d A=%d B=%d failures=%d",
                           count, tally.A, tally.B, failures))
crawl.stderr("resources: " .. fmt(resources))
crawl.stderr("themes: " .. fmt(themes))
crawl.stderr("guards: " .. fmt(guards))
crawl.stderr("traps: " .. fmt(traps))
if failures > 0 then error("e01 generation check failed") end
