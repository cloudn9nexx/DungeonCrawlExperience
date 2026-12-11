-- dlua helpers for tools/playtest (loaded with the terp_file option; called
-- from the wizard-mode Lua prompt). Set-up only: never used to resolve the
-- actions under test.

function pt_floor_line(dx, dy, n)
  local x, y = you.pos()
  for i = 1, n do
    dgn.grid(x + dx * i, y + dy * i, "floor")
  end
  debug.los_changed()
end

function pt_mons(dx, dy, spec)
  local x, y = you.pos()
  dgn.grid(x + dx, y + dy, "floor")
  debug.los_changed()
  return dgn.create_monster(x + dx, y + dy, spec)
end

function pt_find(name)
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.name == name then
      return m
    end
  end
end

-- Stand on a free floor square next to the first monster called name.
function pt_goto_mons(name, dist)
  local m = pt_find(name)
  if not m then
    crawl.mpr("PT: no " .. name)
    return
  end
  dist = dist or 1
  local px, py = you.pos()
  local mx, my = px + m.x, py + m.y   -- monster x/y are player-relative
  for dx = -dist, dist do
    for dy = -dist, dist do
      local x, y = mx + dx, my + dy
      if (dx ~= 0 or dy ~= 0) and dgn.grid(x, y) == dgn.fnum("floor")
         and not dgn.mons_at(x, y) then
        you.moveto(x, y)
        debug.los_changed()
        crawl.mpr("PT: at " .. name)
        return
      end
    end
  end
  crawl.mpr("PT: no room near " .. name)
end

function pt_place_map(name)
  local m = dgn.map_by_name(name)
  for i = 1, 40 do
    if dgn.place_map(m, i <= 20, false) then
      crawl.mpr("PT: placed " .. name)
      return true
    end
  end
  crawl.mpr("PT: failed " .. name)
end

-- Report the keypad direction from the player to the first monster called name.
function pt_dir_to(name)
  local m = pt_find(name)
  if not m then
    crawl.mpr("PT: no " .. name)
    return
  end
  crawl.mpr("PT: dir " .. m.x .. " " .. m.y)
end

function pt_dismiss(name)
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.name == name then
      m.dismiss()
    end
  end
end

-- Stand on the first square holding the named feature.
function pt_goto_feat(feat)
  local f = dgn.fnum(feat)
  for y = 1, dgn.GYM - 2 do
    for x = 1, dgn.GXM - 2 do
      if dgn.grid(x, y) == f then
        you.moveto(x, y)
        debug.los_changed()
        crawl.mpr("PT: on " .. feat)
        return
      end
    end
  end
  crawl.mpr("PT: no " .. feat)
end

function pt_count_feat(feat)
  local f, n = dgn.fnum(feat), 0
  for y = 1, dgn.GYM - 2 do
    for x = 1, dgn.GXM - 2 do
      if dgn.grid(x, y) == f then n = n + 1 end
    end
  end
  crawl.mpr("PT: count " .. feat .. " " .. n)
end
