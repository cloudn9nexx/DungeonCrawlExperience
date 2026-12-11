# usage: scenA.py SRC [name] [seed]   (wizard-mode native build; see README.md)
# Scenario A: tome carried; XL5 by potions of experience (native level-up path).
import sys
from archlib import *
SRC=sys.argv[1]; name=sys.argv[2] if len(sys.argv)>2 else 'scena'; seed=sys.argv[3] if len(sys.argv)>3 else '5'
t=start(SRC,name,seed=seed); wiz_on(t)
pl=give_potions(t); print('POTION LETTER', pl)
for i in range(3): quaff(t,pl)
inv=inventory(t); print('AT XL4 tome:', find_letter(inv,'dusty tome'), 'scroll:', find_letter(inv,'acquirement'))
print('QUAFF TO XL5\n'+quaff(t,pl))
inv=inventory(t); sl=find_letter(inv,'acquirement')
print('AT XL5 tome:', find_letter(inv,'dusty tome'), 'scroll:', sl)
t.send('r',0.8); t.send(sl,1.5); menu1=t.text(); t.send(ESC,0.8)
inv=inventory(t); print('SCROLL AFTER CANCEL:', find_letter(inv,'acquirement'))
t.send('r',0.8); t.send(sl,1.5); menu2=t.text(); t.send(ESC,0.8)
items=lambda m:[l.strip() for l in m.splitlines() if re.match(r'^\s*[a-h] - ',l)]
print('MENU1', items(menu1)); print('SAME AFTER CANCEL', items(menu1)==items(menu2) and bool(items(menu1)))
open(f'{SRC}/{name}-menu.txt','w').write('\n'.join(items(menu1)))
print('HISTORY\n'+history(t))
save_quit(t)
