# Save-compatibility helper (engineering test).
# usage: compat.py <crawl source dir> new <name> <species> <background>   -> create, walk, save
#        compat.py <crawl source dir> load <name>                          -> load, report, save
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from term import Term
SRC, mode, name = sys.argv[1:4]
if mode == 'new':
    sp, bg = sys.argv[4:6]
    t = Term(f'./crawl -name {name} -species "{sp}" -background "{bg}" -seed 11', SRC)
else:
    t = Term(f'./crawl -name {name}', SRC)
ok = t.wait(r'Welcome|choice of weapons', 40)
if 'choice of weapons' in t.text():
    t.send('a', 2); t.wait('Welcome', 20)
print('START', ok, '|', [l for l in t.text().splitlines() if 'Welcome' in l or 'Fire:' in l or 'quiver' in l])
t.send('\x1b', 0.5)
if mode == 'new':
    for k in 'jjkkhl':
        t.send(k, 0.4)
print('STATUS', [l.strip() for l in t.text().splitlines() if 'Fire:' in l or 'quiver' in l or 'Place:' in l])
t.send('#', 1.5); t.send('\x1b', 0.4)
t.send('S', 1); t.send('y', 3); t.pump(2)
print('SAVED', [f for f in os.listdir(os.path.join(SRC, 'saves')) if f.startswith(name)])
