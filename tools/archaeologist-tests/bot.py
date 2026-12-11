# Crude autoplay bot for the native console build (engineering comparison only).
# usage: bot.py SRC NAME SPECIES BACKGROUND SEED MAX_ACTIONS [stop_xl [stop_next_pct]]
# Stops (and saves) once XL >= stop_xl and, if given, progress to the next level >= stop_next_pct.
# Same policy for every background: auto-fight what is in reach (Tab), rest to
# full when hurt and nothing is in view, auto-explore (auto-pickup on), descend
# only at full health once a level is explored. Records XL/place/turns/skills.
import os, re, sys, time, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from term import Term
SRC, name, sp, bg, seed, maxact = sys.argv[1:7]
stop_xl = int(sys.argv[7]) if len(sys.argv) > 7 else 99
stop_next = int(sys.argv[8]) if len(sys.argv) > 8 else 0
opts = ('-extra-opt-last autofight_stop=0 -extra-opt-last autofight_throw=true '
        '-extra-opt-last explore_auto_rest=true -extra-opt-last default_manual_training=false')
t = Term(f'./crawl -name {name} -species "{sp}" -background "{bg}" -seed {seed} {opts}', SRC, rows=40, cols=120)
t.wait(r'Welcome|choice of weapons', 40)
if 'choice of weapons' in t.text():
    t.send('a', 2); t.wait('Welcome', 20)
t.send('\x1b', 0.5)

def stat():
    s = t.text()
    hp = re.search(r'Health:\s*(-?\d+)/(\d+)', s)
    xl = re.search(r'XL:\s*(\d+)', s)
    pl = re.search(r'Place: (\S+)', s)
    nx = re.search(r'Next:\s*(\d+)%', s)
    global next_pct
    next_pct = int(nx.group(1)) if nx else 0
    return (int(hp.group(1)) if hp else None, int(hp.group(2)) if hp else None,
            int(xl.group(1)) if xl else None, pl.group(1) if pl else None, s)

log = []
next_pct = 0
def lastmsg(n=2):
    ls = [l for l in t.text().splitlines() if l.strip()]
    return '\n'.join(ls[-n:])
dead = False
last_place = None
stuck = 0
DEBUG = os.environ.get("BOTDEBUG")
for i in range(int(maxact)):
    hp, mhp, xl, place, s = stat()
    tail = '\n'.join(s.splitlines()[-12:])
    if DEBUG: print("ITER", i, hp, mhp, xl, place, repr(tail[-200:]))
    if re.search(r'You die|You have died|Rest In Peace|Goodbye, ', s):
        dead = True; break
    if '--more--' in lastmsg(1):
        t.send('\r', 0.3); continue
    if 'Select the skills to train' in s:
        t.send('\r', 0.5); continue
    if re.search(r'Increase \(S\)trength', lastmsg(1)):
        t.send('S' if bg in ('Fighter',) else 'D', 0.5); continue
    if re.search(r'\? *\((y|Y)/n\)|\[(y|Y)/n\]|\(y/N\)|\(Y/n\)', tail):
        t.send('y', 0.5); continue
    if xl is not None and (xl > stop_xl or (xl == stop_xl and next_pct >= stop_next)):
        break
    if place != last_place:
        log.append({'i': i, 'place': place, 'xl': xl}); last_place = place
    if hp is not None and mhp and hp < mhp * 0.5:
        t.send('\t', 0.4)
        if re.search(r"can't see any|No reachable|You have no|No target in view", lastmsg()):
            t.send('5', 1.5)
        continue
    t.send('\t', 0.35)
    last = lastmsg()
    if re.search(r"can't see any susceptible|No reachable target|You have no|No target in view", last):
        if hp is not None and mhp and hp < mhp:
            t.send('5', 1.5)
            if not re.search(r"can't rest|not while|nearby", lastmsg(), re.I):
                continue
        t.send('o', 0.8)
        last = lastmsg()
        if re.search(r'Done exploring|explored|Partly explored|nothing left', last):
            d = '<' if bg == 'Delver' else '>'
            t.send('G', 0.5); t.send(d, 0.5); t.send('\r', 1.5)
            t.send(d, 1.0)
            stuck += 1
            if stuck > 25:
                break
        else:
            stuck = 0

hp, mhp, xl, place, s = stat()
t.send('#', 1.5); t.send('\x1b', 0.4)
dump = os.path.join(SRC, 'morgue', name + '.txt')
for _ in range(20):
    if os.path.exists(dump): break
    time.sleep(0.5)
time.sleep(0.5)
info = {'name': name, 'bg': bg, 'sp': sp, 'seed': seed, 'dead': dead, 'xl': xl, 'place': place,
        'hp': f'{hp}/{mhp}', 'places': log}
if os.path.exists(dump):
    d = open(dump, errors='replace').read()
    m = re.search(r'Turns: ([\d.]+)', d) or re.search(r'Turn ([\d.]+)', d)
    info['turns'] = m.group(1) if m else None
    sk = re.findall(r'^ [+\-*O ] Level ([\d.]+)(?:\(\d+\.\d+\))? (\w[\w &]+)$', d, re.M)
    info['skills'] = {n.strip(): l for l, n in sk}
    info['equipped'] = re.findall(r'^ ?([a-zA-Z]) - (.*\((?:weapon|worn)\).*)$', d, re.M)[:8]
if not dead:
    t.send('S', 1); t.send('y', 3)
print(json.dumps(info))
