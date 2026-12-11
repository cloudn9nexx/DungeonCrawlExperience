# usage: scenB.py SRC 1|2   (phase 1: drop tome, reach XL5, save; phase 2: reload, pick up)
# B: drop tome at XL1, reach XL5 elsewhere, save/reload, return, pick up.
import sys
from archlib import *
SRC=sys.argv[1]; phase=sys.argv[2]; name='scenb'
if phase=='1':
    t=start(SRC,name,seed=5); wiz_on(t)
    pl=give_potions(t)
    inv=inventory(t); tl=find_letter(inv,'dusty tome')
    t.send('l',0.6)                      # step east, drop the tome there
    print('DROP\n'+drop(t,'dusty tome'))
    t.send('h',0.6)                      # step back west
    for i in range(4): quaff(t,pl)
    inv=inventory(t); print('AT XL5 tome:', find_letter(inv,'dusty tome'), 'scroll:', find_letter(inv,'acquirement'))
    print('HISTORY\n'+'\n'.join(history(t).splitlines()[-8:]))
    save_quit(t)
else:
    t=start(SRC,name,new=False); wiz_on(t)
    print('RELOADED XL', xl(t))
    t.send('l',0.8); print('ON SQUARE\n'+msgs(t,2))
    print('PICKUP\n'+pickup(t))
    inv=inventory(t); sl=find_letter(inv,'acquirement'); print('AFTER PICKUP tome:', find_letter(inv,'dusty tome'), 'scroll:', sl)
    pl=find_letter(inv,'potions? of experience')
    for i in range(2): quaff(t,pl)
    inv=inventory(t); print('AFTER 2 MORE LEVELS scroll:', find_letter(inv,'acquirement'), 'count line:', [l for l in inv.splitlines() if 'acquirement' in l])
    # drop the scroll and pick it up again: still exactly one scroll, no new messages
    print(drop(t,'acquirement')); print(pickup(t))
    inv=inventory(t); print('AFTER SCROLL DROP+PICKUP', [l for l in inv.splitlines() if 'acquirement' in l or 'tome' in l])
    t.send('r',0.8); t.send(find_letter(inv,'acquirement'),1.5); print('MENU\n'+'\n'.join(l for l in t.text().splitlines() if re.match(r'^\s*[a-h] - ',l))); t.send(ESC,0.8)
    save_quit(t)
