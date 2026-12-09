# Native wizard-mode fixture: character on D:3 standing on the E01 resource, picked up.
# usage: fixture.py NAME SPECIES BACKGROUND SEED WEAPONKEY
import sys, re, shutil, os; sys.path.insert(0, '.')
from term import Term
name, sp, bg, seed, wk = sys.argv[1:6]
SRC = os.environ.get('E01_CRAWL_SRC', '/home/user/native/crawl-ref/source')
t = Term(f'{SRC}/crawl -name {name} -species {sp} -background {bg} -wizard -seed {seed}', SRC)
t.wait('choice of weapons|Welcome|Game seed', 30)
if 'choice of weapons' in t.text(): t.send(wk, 2)
t.wait('Game seed', 30)
t.send('&', 1); t.wait('Confirm with'); t.send('wiz\r', 1)
t.send('~', 1); t.send('D', 1); t.send('3\r', 5)
xl = sys.argv[7] if len(sys.argv) > 7 else '1'
if xl != '1':
    t.send('&', 1); t.send('l', 1); t.send(xl + '\r', 2); t.send('\x1b', 1); t.send('\x1b', 1)
lua = ('local e=dgn.persist.e01; local gx,gy=dgn.max_bounds(); local f; '
       'for x=1,gx-2 do for y=1,gy-2 do for _,it in ipairs(dgn.items_at(x,y)) do '
       'if string.find(it.name(), e.resource, 1, true) then f={x,y} end end end end; '
       'you.teleport_to(f[1],f[2]); '
       'crawl.mpr("E01FX "..e.variant.." | "..e.resource.." | "..e.consumable.." | "..e.theme.." | "..e.guard.." | "..e.trap)')
t.send('&', 1); t.send('\x14', 1); t.send(lua + '\r', 2); t.send('\x1b', 1); t.send('\x1b', 1)
t.send(',', 2)
if len(sys.argv) > 6 and sys.argv[6] == 'hall':
    leaders = {'gnolls': 'gnoll sergeant', 'orcs': 'orc warrior', 'kobolds': 'kobold brigand', 'beasts': 'hound'}
    lua2 = ('local e=dgn.persist.e01; local L={gnolls="gnoll sergeant",orcs="orc warrior",kobolds="kobold brigand",beasts="hound"}; '
            'local gx,gy=dgn.max_bounds(); local lp; for x=1,gx-2 do for y=1,gy-2 do local m=dgn.mons_at(x,y); '
            'if m and m.name==L[e.theme] then lp={x,y} end end end; local best; '
            'for x=lp[1]-6,lp[1]+6 do for y=lp[2]-6,lp[2]+6 do local d=math.max(math.abs(x-lp[1]),math.abs(y-lp[2])); '
            'if d>=6 and dgn.feature_name(dgn.grid(x,y))=="floor" and not dgn.mons_at(x,y) and dgn.in_vault(x,y) then best={x,y} end end end; '
            'you.teleport_to(best[1],best[2]); crawl.mpr("E01HALL "..best[1]..","..best[2])')
    t.send('&', 1); t.send('\x14', 1); t.send(lua2 + '\r', 2); t.send('\x1b', 1); t.send('\x1b', 1)
scr = t.text()
print(scr)
t.send('&', 1); t.send('\x19', 1)  # suppress wizard mode display
t.send('S', 1); t.send('y', 3)
t.pump(2)
print('SAVE', [f for f in __import__('os').listdir(SRC + '/saves') if f.startswith(name)])
