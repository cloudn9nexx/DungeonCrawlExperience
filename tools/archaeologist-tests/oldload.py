# Load a save with an (older) build and print the first screen.
# usage: oldload.py SRC NAME
import sys
from archlib import *
from term import Term
t=Term('./crawl -name ' + sys.argv[2], sys.argv[1]); t.pump(6); print(t.text())
