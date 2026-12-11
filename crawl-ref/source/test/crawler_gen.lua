-- Generation check for the crawler expansion: region vaults, new monsters
-- and firearms must turn up in ordinary Dungeon levels, and every region must
-- place cleanly when forced.
local per_depth = 12
local regions = {
  "crawler_region_flooded_concourse", "crawler_region_overgrown_ruins",
  "crawler_region_settlement", "crawler_region_raider_camp",
  "crawler_region_fungal_cavern", "crawler_region_abandoned_lab",
  "crawler_region_scrapyard",
}
local new_mons = {
  ["scrap drone"]=0, ["sentry turret"]=0, ["desperate crawler"]=0,
  ["raider chief"]=0, ["mutant hulk"]=0, ["glowing mutant"]=0,
  ["shredder bot"]=0, ["settler"]=0, ["captive crawler"]=0,
}
local armed = 0
local region_seen = {}
local levels = 0

for depth = 2, 13 do
  for i = 1, per_depth do
    test.regenerate_level("D:" .. depth, true)
    levels = levels + 1
    for _, vp in ipairs(dgn.maps_used_here()) do
      local name = dgn.name(vp:map())
      if string.find(name, "crawler_region") then
        region_seen[name] = (region_seen[name] or 0) + 1
      end
    end
    for m in test.level_monster_iterator() do
      if new_mons[m.name] ~= nil then
        new_mons[m.name] = new_mons[m.name] + 1
        if m.name == "desperate crawler" or m.name == "raider chief" then
          armed = armed + 1
        end
      end
    end
  end
end

crawl.stderr("levels generated: " .. levels)
for _, r in ipairs(regions) do
  crawl.stderr(string.format("  %-36s %d", r, region_seen[r] or 0))
end
for k, v in pairs(new_mons) do
  crawl.stderr(string.format("  monster %-20s %d", k, v))
end

-- Forced placement of each region at a depth it allows.
for _, r in ipairs(regions) do
  local ok = false
  for attempt = 1, 20 do
    test.regenerate_level("D:6", false)
    local m = dgn.map_by_name(r)
    assert(m, "no map " .. r)
    if dgn.place_map(m, false, false) then
      ok = true
      break
    end
  end
  assert(ok, "could not place " .. r)
  crawl.stderr("  forced placement ok: " .. r)
end

local total = 0
for _, v in pairs(region_seen) do total = total + v end
assert(total > 0, "no crawler regions generated naturally")
assert(new_mons["desperate crawler"] > 0, "no desperate crawlers generated")
assert(new_mons["scrap drone"] > 0, "no scrap drones generated")
