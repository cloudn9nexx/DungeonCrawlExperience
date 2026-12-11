# Make the browser fixture: Human Archaeologist (seed 21), XL4, carrying the tome and 9
# potions of experience (wizard mode). usage: mkweb.py SRC NAME  -> SRC/saves/NAME.cs
import sys, shutil
from archlib import *
SRC=sys.argv[1]; name=sys.argv[2]
t=start(SRC,name,seed=21); wiz_on(t)
pl=give_potions(t)
for i in range(3): quaff(t,pl)
inv=inventory(t); print(inv)
save_quit(t)
