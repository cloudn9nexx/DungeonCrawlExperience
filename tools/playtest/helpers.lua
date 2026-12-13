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

function pt_find_like(pat)
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if string.find(m.name, pat) or string.find(m.base_name, pat) then
      return m
    end
  end
end

function pt_goto_like(pat)
  local m = pt_find_like(pat)
  if not m then
    crawl.mpr("PT: no " .. pat)
    return
  end
  local px, py = you.pos()
  local mx, my = px + m.x, py + m.y
  for dx = -1, 1 do
    for dy = -1, 1 do
      local x, y = mx + dx, my + dy
      if (dx ~= 0 or dy ~= 0) and dgn.grid(x, y) == dgn.fnum("floor")
         and not dgn.mons_at(x, y) then
        you.moveto(x, y)
        debug.los_changed()
        crawl.mpr("PT: dir " .. (-dx) .. " " .. (-dy))
        return
      end
    end
  end
  crawl.mpr("PT: no room near " .. pat)
end

function pt_goto_marker(value)
  local x, y = dgn.find_marker_position_by_prop("dce_facility", value)
  if not x then
    crawl.mpr("PT: no marker " .. value)
    return
  end
  for dx = -1, 1 do
    for dy = -1, 1 do
      local nx, ny = x + dx, y + dy
      if (dx ~= 0 or dy ~= 0) and dgn.grid(nx, ny) == dgn.fnum("floor")
         and not dgn.mons_at(nx, ny) then
        you.moveto(nx, ny)
        debug.los_changed()
        crawl.mpr("PT: dir " .. (-dx) .. " " .. (-dy))
        return
      end
    end
  end
  crawl.mpr("PT: no room near " .. value)
end

function pt_safe_here()
  local x, y = you.pos()
  crawl.mpr("PT: safe " .. tostring(dgn.fprop_at(x, y, 8388608)))
end

function pt_skill(name)
  crawl.mpr("PT: skill " .. string.format("%.1f", you.skill(name)))
end

function pt_goto_item(pat)
  for y = 1, dgn.GYM - 2 do
    for x = 1, dgn.GXM - 2 do
      local its = dgn.items_at(x, y)
      if its then
        for _, it in ipairs(its) do
          if string.find(it.name(), pat) then
            you.moveto(x, y)
            debug.los_changed()
            crawl.mpr("PT: on item " .. it.name())
            return
          end
        end
      end
    end
  end
  crawl.mpr("PT: no item " .. pat)
end

function pt_mons_list()
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    crawl.mpr("PT: m " .. m.name)
  end
  crawl.mpr("PT: m end")
end

function pt_corridor(n)
  local x, y = you.pos()
  for i = -1, n do
    dgn.grid(x + i, y, "floor")
    dgn.grid(x + i, y - 1, "rock_wall")
    dgn.grid(x + i, y + 1, "rock_wall")
  end
  dgn.grid(x - 2, y, "rock_wall")
  dgn.grid(x + n + 1, y, "rock_wall")
  debug.los_changed()
end

function pt_safe_edge()
  for y = 2, dgn.GYM - 3 do
    for x = 2, dgn.GXM - 3 do
      if dgn.fprop_at(x, y, 8388608) and not dgn.mons_at(x, y)
         and not feat.is_solid(dgn.grid(x, y)) then
        for dx = -1, 1 do
          for dy = -1, 1 do
            local ox, oy = x + dx, y + dy
            if not dgn.fprop_at(ox, oy, 8388608)
               and dgn.grid(ox, oy) == dgn.fnum("floor")
               and not dgn.mons_at(ox, oy) then
              you.moveto(x, y)
              debug.los_changed()
              crawl.mpr("PT: edge " .. dx .. " " .. dy)
              return
            end
          end
        end
      end
    end
  end
  crawl.mpr("PT: no edge")
end

-- The neighborhood boss of this map (set-up for its fight: weakened, and the
-- player placed beside it). Reports the direction to it.
function pt_boss(weaken)
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.has_prop("dce_boss_rank") then
      crawl.mpr("PT: boss " .. m.name)
      if weaken then m.set_hp(1) end
      local px, py = you.pos()
      local mx, my = px + m.x, py + m.y
      for dx = -1, 1 do
        for dy = -1, 1 do
          local x, y = mx + dx, my + dy
          if (dx ~= 0 or dy ~= 0) and not feat.is_solid(dgn.grid(x, y))
             and not dgn.mons_at(x, y) then
            you.moveto(x, y)
            debug.los_changed()
            crawl.mpr("PT: dir " .. (-dx) .. " " .. (-dy))
            return
          end
        end
      end
    end
  end
  crawl.mpr("PT: no boss")
end

function pt_base(name)
  crawl.mpr("PT: base " .. string.format("%.1f", you.base_skill(name)))
end

function pt_prop(pat, key)
  local m = pt_find_like(pat)
  if m and m.has_prop(key) then
    crawl.mpr("PT: prop " .. tostring(m.get_prop(key)))
  else
    crawl.mpr("PT: prop none")
  end
end

function pt_hurt(pat, hp)
  local m = pt_find_like(pat)
  if m then m.set_hp(hp) end
end

function pt_inv(pat)
  for _, it in ipairs(items.inventory()) do
    if string.find(it.name(), pat) then
      crawl.mpr("PT: inv " .. items.index_to_letter(it.slot) .. " " .. it.name())
      return
    end
  end
  crawl.mpr("PT: inv none")
end

function pt_inv_count(pat)
  local n = 0
  for _, it in ipairs(items.inventory()) do
    if string.find(it.name(), pat) then n = n + 1 end
  end
  crawl.mpr("PT: invcount " .. n)
end

-- Stand inside a safe room next to its door. Reports the direction to the
-- door and, from the door, the direction to the outside.
function pt_safe_door()
  local S = 8388608
  for y = 2, dgn.GYM - 3 do
    for x = 2, dgn.GXM - 3 do
      local f = dgn.feature_name(dgn.grid(x, y))
      if dgn.fprop_at(x, y, S) and string.find(f, "door") then
        local ix, iy, ox, oy
        for dx = -1, 1 do
          for dy = -1, 1 do
            local nx, ny = x + dx, y + dy
            if (dx == 0 or dy == 0) and dgn.grid(nx, ny) == dgn.fnum("floor")
               and not dgn.mons_at(nx, ny) then
              if dgn.fprop_at(nx, ny, S) then ix, iy = nx, ny
              else ox, oy = nx, ny end
            end
          end
        end
        if ix and ox then
          you.moveto(ix, iy)
          debug.los_changed()
          crawl.mpr("PT: door " .. (x - ix) .. " " .. (y - iy) .. " out "
                    .. (ox - x) .. " " .. (oy - y))
          return
        end
      end
    end
  end
  crawl.mpr("PT: no door")
end

-- Remove hostile creatures only (keeps guides, settlers and companions).
function pt_clear()
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if not m.wont_attack then
      m.dismiss()
    end
  end
end

function pt_spells()
  crawl.mpr("PT: spells [" .. table.concat(you.spells(), ",") .. "]")
end

function pt_corpse_near(n)
  local x, y = you.pos()
  for i = -n, n do
    local its = dgn.items_at(x + i, y)
    if its then
      for _, it in ipairs(its) do
        if string.find(it.name(), "corpse") then
          crawl.mpr("PT: corpse " .. i)
          return
        end
      end
    end
  end
  crawl.mpr("PT: corpse none")
end

function pt_max_hd()
  local hd, who, bhd = 0, "none", nil
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if not m.wont_attack and not m.has_prop("dce_boss_rank") and m.hd > hd then
      hd, who = m.hd, m.name
    elseif m.has_prop("dce_boss_rank") then
      bhd = m.hd
    end
  end
  crawl.mpr("PT: maxhd " .. hd .. " " .. who)
  crawl.mpr("PT: bosshd " .. (bhd or 0))
end
function pt_world() for l in string.gmatch(dgn.dce_world(), "[^\n]+") do crawl.mpr("PT: W " .. l) end crawl.mpr("PT: W end") end
function pt_here() for l in string.gmatch(dgn.dce_world(), "[^\n]+") do if string.sub(l, 1, 2) == "H " then crawl.mpr("PT: W " .. l) end end end
function pt_links() for l in string.gmatch(dgn.dce_links_here(), "[^\n]+") do crawl.mpr("PT: K " .. l) end crawl.mpr("PT: K end") end
function pt_moveto(x, y) you.moveto(x, y) debug.los_changed() crawl.mpr("PT: at " .. x .. " " .. y) end
function pt_pskill(key, rank) local r, t if rank then r, t = dgn.dce_pskill(key, rank) else r, t = dgn.dce_pskill(key) end crawl.mpr("PT: pskill " .. key .. " " .. string.format("%d", r) .. " " .. t) end
function pt_social() for l in string.gmatch(dgn.dce_social(), "[^\n]+") do crawl.mpr("PT: S " .. l) end crawl.mpr("PT: S end") end
function pt_give(kind, spell) dgn.dce_give(kind, spell) crawl.mpr("PT: gave " .. kind) end
function pt_spellinfo(name) crawl.mpr(string.format("PT: spellinfo %d %d %d", spells.mana_cost(name), spells.range(name), spells.power(name))) end
function pt_mp() local a, b = you.mp() crawl.mpr(string.format("PT: mp %d %d", a, b)) end
function pt_clear_near(r)
  local x, y = you.pos()
  for m in iter.mons_rect_iterator(dgn.point(x - r, y - r), dgn.point(x + r, y + r)) do
    m.dismiss()
  end
end
function pt_at(dx, dy) local x, y = you.pos() local m = dgn.mons_at(x + dx, y + dy) crawl.mpr("PT: at " .. (m and m.name or "none")) end
function pt_pet_prop(key)
  for m in iter.mons_rect_iterator(dgn.point(1, 1), dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.has_prop("dce_pet") then
      crawl.mpr("PT: prop " .. (m.has_prop(key) and tostring(m.get_prop(key)) or "none"))
      return
    end
  end
  crawl.mpr("PT: prop nopet")
end
function pt_goto_pet()
  for m in iter.mons_rect_iterator(dgn.point(1, 1), dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.has_prop("dce_pet") then
      local px, py = you.pos()
      for _, d in ipairs({{1,0},{-1,0},{0,1},{0,-1},{1,1},{-1,-1},{1,-1},{-1,1}}) do
        local x, y = px + m.x + d[1], py + m.y + d[2]
        if not dgn.mons_at(x, y) and dgn.in_bounds(x, y) then
          dgn.grid(x, y, "floor")
          you.moveto(x, y)
          debug.los_changed()
          crawl.mpr("PT: by pet")
          return
        end
      end
    end
  end
end
function pt_pet_dbg()
  local px, py = you.pos()
  for m in iter.mons_rect_iterator(dgn.point(1, 1), dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if math.abs(m.x) <= 8 and math.abs(m.y) <= 8 then
      crawl.mpr(string.format("PT: dbg %s at %d,%d hp %d beh %s wont_attack %s target %d,%d pet %s",
        m.name, m.x, m.y, m.hp, tostring(m.beh), tostring(m.wont_attack), m.targetx - px, m.targety - py,
        tostring(m.has_prop("dce_pet"))))
    end
  end
end
-- A creature next to the companion, on the side away from the crawler.
function pt_mons_by_pet(spec)
  local px, py = you.pos()
  for m in iter.mons_rect_iterator(dgn.point(1, 1), dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.has_prop("dce_pet") then
      local ax, ay = px + m.x, py + m.y
      local dx = m.x >= 0 and 1 or -1
      dgn.grid(ax + dx, ay, "floor")
      debug.los_changed()
      return dgn.create_monster(ax + dx, ay, spec)
    end
  end
end
-- Dismiss everything but the companion.
function pt_clear_foes()
  for m in iter.mons_rect_iterator(dgn.point(1, 1), dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if not m.has_prop("dce_pet") then m.dismiss() end
  end
end

-- Threat the crawler is shown for the map's district boss (after pt_boss,
-- which stands the crawler beside it): "PT: bossthreat <0-3>".
function pt_boss_threat()
  for dx = -1, 1 do
    for dy = -1, 1 do
      local mi = monster.get_monster_at(dx, dy)
      if mi and (dx ~= 0 or dy ~= 0) and mi:is_unique() ~= nil then
        local m = dgn.mons_at(select(1, you.pos()) + dx, select(2, you.pos()) + dy)
        if m and m.has_prop("dce_boss_rank") then
          crawl.mpr("PT: bossthreat " .. mi:threat())
          return
        end
      end
    end
  end
  crawl.mpr("PT: bossthreat none")
end

-- Creatures of 6+ hit dice on the map other than its boss, with the vault
-- that placed them if any: "PT: ood <hd> <name> <attitude> <vault|->".
function pt_ood()
  for m in iter.mons_rect_iterator(dgn.point(1, 1),
                                   dgn.point(dgn.GXM - 2, dgn.GYM - 2)) do
    if m.hd >= 6 and not m.has_prop("dce_boss_rank") then
      local px, py = you.pos()
      local x, y = px + m.x, py + m.y
      local vp = dgn.vault_at(x, y)
      local vn = vp and dgn.name(vp:map()) or "-"
      crawl.mpr("PT: ood " .. m.hd .. " " .. m.name .. " "
                .. (m.wont_attack and "peaceful" or "hostile") .. " " .. vn)
    end
  end
  crawl.mpr("PT: ood end")
end

-- Draw n random monsters on this map as wandering spawns would (generated,
-- tallied, removed): "PT: spawns maxhd <hd> <name> over6 <count>".
function pt_spawn_census(n)
  local px, py = you.pos()
  local best, who, over = 0, "none", 0
  for i = 1, n do
    local x, y
    for t = 1, 50 do
      x, y = crawl.random2(dgn.GXM - 2) + 1, crawl.random2(dgn.GYM - 2) + 1
      if not feat.is_solid(dgn.grid(x, y)) and not dgn.mons_at(x, y)
         and (math.abs(x - px) > 8 or math.abs(y - py) > 8) then break end
    end
    local m = dgn.create_monster(x, y, "random")
    if m then
      if m.hd >= 6 then over = over + 1 end
      if m.hd > best then best, who = m.hd, m.name end
      m.dismiss()
    end
  end
  crawl.mpr("PT: spawns maxhd " .. best .. " " .. who .. " over6 " .. over)
end
