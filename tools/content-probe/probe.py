# Native end-to-end probe of the content fixtures (engineering test, not a design).
# usage: python3 probe.py <crawl source dir> <phase: new|reload> [name]
# new:    creates Probe Synth / Probe Gunner, inspects the D:1 test vault, memorises and
#         casts Probe Laser, fires the probe pistol at a probe drone, dumps, saves.
# reload: loads the save, dumps again, saves.
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from term import Term

SRC, phase = sys.argv[1], sys.argv[2]
name = sys.argv[3] if len(sys.argv) > 3 else 'probe'
ESC = '\x1b'

def lua(t, code):
    t.send('&', 0.8)
    t.send('\x14', 0.8)          # wizard: Lua console (Ctrl-T)
    t.send(code + '\r', 1.5)
    out = t.text()
    t.send(ESC, 0.4); t.send(ESC, 0.4)
    return out

def dump(t, tag):
    t.send('#', 1.5)
    t.send(ESC, 0.4)
    path = os.path.join(SRC, 'morgue', name + '.txt')
    if os.path.exists(path):
        os.replace(path, os.path.join(SRC, 'morgue', f'{name}-{tag}.txt'))
        print('DUMP', f'{name}-{tag}.txt')

if phase == 'new':
    cmd = f'./crawl -name {name} -species "Probe Synth" -background "Probe Gunner" -wizard -seed 7'
else:
    cmd = f'./crawl -name {name} -wizard'
t = Term(cmd, SRC)
ok = t.wait(r'Welcome|Game seed|\$ ', 40)
print('START', ok)
print(t.text())
t.send(ESC, 0.5)

if phase == 'new':
    t.send('&', 1)
    if t.wait('Confirm|really|wizard', 3):
        t.send('wiz\r', 1)
    t.send(ESC, 0.4)
    t.send('&', 1); t.send('l', 1); t.send('5\r', 2); t.send(ESC, 0.5); t.send(ESC, 0.5)
    print(lua(t,
        'local s=""; local gx,gy=dgn.max_bounds(); '
        'for x=1,gx-2 do for y=1,gy-2 do '
        ' local m=dgn.mons_at(x,y); if m and (string.find(m.name,"probe") or string.find(m.name,"raider")) then s=s.."M:"..m.name.."@"..x..","..y.." " end '
        ' for _,it in ipairs(dgn.items_at(x,y)) do if string.find(it.name(),"robe") then s=s.."I:"..it.name().."@"..x..","..y.." " end end '
        'end end; crawl.mpr("VAULT "..s)'))
    t.send('&', 1); t.send('G', 2); t.send(ESC, 0.5)   # wizard: dismiss all monsters
    t.send('M', 1.5); print('MEMORISE MENU\n' + t.text())
    t.send('a', 1.5); t.send('y', 1.5)
    t.wait('finish memorising|interrupted', 15); t.send(ESC, 0.5)
    # Put a drone 3 squares away along a clear straight line.
    print(lua(t,
        'local px,py=you.pos(); local done=false; '
        'for _,d in ipairs({{1,0},{-1,0},{0,1},{0,-1},{1,1},{-1,-1},{1,-1},{-1,1}}) do if not done then '
        ' local ok=true; for i=1,3 do local x,y=px+d[1]*i,py+d[2]*i; '
        '  if dgn.feature_name(dgn.grid(x,y))~="floor" or dgn.mons_at(x,y) then ok=false end end; '
        ' if ok then dgn.create_monster(px+d[1]*3,py+d[2]*3,"probe drone"); done=true; crawl.mpr("DRONE "..d[1]..","..d[2]) end '
        'end end; if not done then crawl.mpr("NO LINE") end'))
    for _ in range(3):
        t.send('f', 1); t.send('.', 2); t.send(ESC, 0.5)
    print('AFTER FIRE\n' + t.text())
    for _ in range(3):   # 45% failure at this skill: try a few casts
        t.send('z', 1); t.send('a', 1); t.send('Y', 1); t.send('.', 2); t.send(ESC, 0.5)
    print('AFTER CAST\n' + t.text())
    t.send('\x10', 1.5)    # Ctrl-P: message history
    print('MESSAGES\n' + t.text()); t.send(ESC, 0.5)

dump(t, phase)
t.send('S', 1)
t.send('y', 3)
t.pump(2)
print('SAVES', sorted(os.listdir(os.path.join(SRC, 'saves'))))
