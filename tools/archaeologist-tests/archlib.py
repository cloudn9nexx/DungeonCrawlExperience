# Helpers for the Archaeologist native tests (pty + pyte, wizard-mode console build).
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from term import Term
ESC='\x1b'; RIGHT='\x1bOC'
def start(SRC, name, seed=None, new=True, bg='Archaeologist', sp='Human'):
    if new:
        t=Term(f'./crawl -name {name} -species {sp} -background {bg} -seed {seed} -wizard', SRC)
    else:
        t=Term(f'./crawl -name {name} -wizard', SRC)
    t.wait('Welcome', 40); t.send(ESC,0.5)
    return t
def msgs(t, n=8):
    ls=[l for l in t.text().splitlines() if l.strip()]
    return '\n'.join(ls[-n:])
def wiz_on(t):
    t.send('&',1)
    if re.search('Confirm with', t.text()):
        t.send('wiz\r',1)
    t.send(ESC,0.5); t.send(ESC,0.5)
def set_xl(t, xl):
    t.send('&',0.8); t.send('l',0.8); t.send(f'{xl}\r',1.5)
    for _ in range(6):
        if '--more--' in t.text(): t.send('\r',0.6)
        if re.search(r'Increase \(S\)trength', t.text()): t.send('d',0.6)
    return msgs(t, 12)
def inventory(t):
    pages=[]
    t.send('i',1)
    for _ in range(4):
        ls=t.text().splitlines()
        top=[l for l in ls[:20] if l.strip()]
        pages.append('\n'.join(top))
        t.send(RIGHT,0.8)
    t.send(ESC,0.5)
    seen=[]; out=[]
    for p in pages:
        if p.splitlines()[0] in seen: continue
        seen.append(p.splitlines()[0]); out.append(p)
    return '\n'.join(out)
def find_letter(inv, pat):
    m=re.search(r'^ ([a-zA-Z]) - .*'+pat, inv, re.M)
    return m.group(1) if m else None
def save_quit(t):
    t.send('S',1); t.send('y',3); t.pump(2)
def give_potions(t, n=12):
    t.send('&',0.8); t.send('o',0.8); t.send('!',0.8); t.send('experience\r',1.0); t.send('g',1.0)
    inv=inventory(t)
    return find_letter(inv,'potions? of experience')
def more(t, k=20):
    for _ in range(k):
        full=t.text(); last=msgs(t,1)
        if re.search(r'Increase \(S\)trength', last): t.send('D',0.8)
        elif '--more--' in last: t.send('\r',0.6)
        elif 'Select the skills to train' in full: t.send('\r',0.8)
        else: break
def xl(t):
    m=re.search(r'XL:\s*(\d+)', t.text()); return int(m.group(1)) if m else None
def quaff(t, letter):
    t.send('q',0.6); t.send(letter,1.5); more(t)
    out=msgs(t,10); print('  XL now', xl(t)); return out
def history(t):
    t.send('\x10',1.0); h=t.text(); t.send(ESC,0.5); return h
def drop(t, pat):
    t.send('d',1.0)
    for _ in range(5):
        top='\n'.join(t.text().splitlines()[:20])
        L=find_letter(top, pat)
        if L: break
        t.send(RIGHT,0.8)
    if not L:
        t.send(ESC,0.5); return 'NOT FOUND '+pat
    t.send(L,0.6); t.send('\r',1.2); more(t)
    return msgs(t,1)
def pickup(t):
    t.send('g',1.2)
    if 'Pick up what' in t.text() or 'select' in t.text():
        t.send(',',0.5); t.send('\r',1.0)   # select all, accept
    more(t)
    return msgs(t,8)
