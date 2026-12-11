# usage: scenC.py SRC
# C: drop and recover the tome before XL5: stays a tome; unlocks at XL5 in pack.
import sys
from archlib import *
SRC=sys.argv[1]; name='scenc'
t=start(SRC,name,seed=6); wiz_on(t)
pl=give_potions(t)
inv=inventory(t); tl=find_letter(inv,'dusty tome')
print('DROP\n'+drop(t,'dusty tome'))
for i in range(2): quaff(t,pl)
print('PICKUP AT XL3\n'+pickup(t))
inv=inventory(t); print('XL3 tome:', find_letter(inv,'dusty tome'), 'scroll:', find_letter(inv,'acquirement'))
for i in range(2): quaff(t,pl)
inv=inventory(t); print('XL5 tome:', find_letter(inv,'dusty tome'), 'scroll:', find_letter(inv,'acquirement'))
print('HISTORY\n'+'\n'.join(history(t).splitlines()[-7:]))
t.send('Q',1); t.send('yes\r',2)
