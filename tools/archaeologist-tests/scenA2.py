# Scenario A part 2 (after scenA.py): reload, same choices, acquire, pick up, three more levels.
# usage: scenA2.py SRC [name]
import sys
from archlib import *
SRC=sys.argv[1]; name=sys.argv[2] if len(sys.argv)>2 else 'scena'
t=start(SRC,name,new=False); wiz_on(t)
inv=inventory(t); sl=find_letter(inv,'acquirement'); pl=find_letter(inv,'potions? of experience'); print('SCROLL AFTER RELOAD', sl)
t.send('r',0.8); t.send(sl,1.5); menu=t.text()
items=[l.strip() for l in menu.splitlines() if re.match(r'^\s*[a-h] - ',l)]
before=open(f'{SRC}/{name}-menu.txt').read().splitlines()
print('MENU AFTER RELOAD', items); print('SAME AFTER RELOAD', items==before)
t.send('a',1.0); t.send('y',2.0); more(t)
print('AFTER ACQUIRE\n'+msgs(t,3))
t.send('g',1.2); more(t); print('PICKUP\n'+msgs(t,2))
inv=inventory(t); print('INV AFTER ACQUIRE\n'+inv)
print('SCROLL LEFT:', find_letter(inv,'acquirement'), 'TOME:', find_letter(inv,'dusty tome'))
for i in range(3): quaff(t,pl)
inv=inventory(t); print('AFTER 3 MORE LEVELS: scroll', find_letter(inv,'acquirement'), 'tome', find_letter(inv,'dusty tome'))
print('HISTORY\n'+history(t))
save_quit(t)
