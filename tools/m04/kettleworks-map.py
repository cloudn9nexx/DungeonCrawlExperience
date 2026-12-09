#!/usr/bin/env python3
"""Draws the Kettleworks map (Milestones 04-05) and checks its connectivity.

Prints the MAP block used in crawl-ref/source/dat/des/dce/kettleworks.des.
Edit the layout here, run `python3 tools/m04/kettleworks-map.py > /tmp/map`,
and paste the result between MAP and ENDMAP. Glyph legend: see the .des file.
"""
import sys
from collections import deque

W, H = 72, 44
g = [['X'] * W for _ in range(H)]


def put(x, y, c):
    g[y][x] = c


def room(x0, y0, x1, y1, wall='v', floor='.'):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            edge = x in (x0, x1) or y in (y0, y1)
            if edge:
                if g[y][x] in 'X':
                    g[y][x] = wall
            else:
                g[y][x] = floor


def fill(x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            g[y][x] = c


def corridor(x0, y0, x1, y1, c='.'):
    """Straight corridor with metal walls either side."""
    for y in range(min(y0, y1), max(y0, y1) + 1):
        for x in range(min(x0, x1), max(x0, x1) + 1):
            g[y][x] = c
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if g[y + dy][x + dx] == 'X':
                    g[y + dy][x + dx] = 'v'


# 1. Intake (arrival; the three ways up and out).
room(1, 1, 12, 10)
put(3, 3, '{'); put(3, 6, '('); put(3, 8, '[')
put(7, 3, 'Q')                      # sponsor uplink
fill(7, 7, 9, 8, 'p')               # supply drop pad
put(5, 5, '%')
# 2. Freight lift bay.
room(12, 1, 20, 7)
put(12, 4, '+')
fill(15, 2, 17, 4, 'q'); put(16, 3, 'L')   # lift console on its pad
# 3. Boiler hall, west manifold corridor (g) from the lift bay.
room(23, 1, 48, 13)
corridor(20, 5, 23, 5, 'g'); put(20, 5, '+'); put(23, 5, '+')
for x in range(26, 47, 4):
    put(x, 3, 'v'); put(x, 11, 'v')
put(35, 6, 'K')                     # pressure console
put(28, 8, '$'); put(42, 4, '%')
put(31, 9, '1'); put(39, 3, '1'); put(44, 9, '2')
# 4. Lamplighter camp (the old Assay office), east manifold corridor (e).
room(52, 1, 68, 10)
corridor(48, 6, 52, 6, 'e'); put(48, 6, '+'); put(52, 6, '+')
put(60, 4, 'Z')                     # broker's table
put(56, 3, 'Y'); put(63, 6, 'C'); put(57, 8, 'C')
put(65, 3, '*'); put(66, 8, '%')
# 5. Rig workshop, below the boiler hall.
room(23, 13, 35, 19)
put(29, 13, '+')
put(25, 15, 'R')                    # arc-welding rig
put(32, 17, '%'); put(31, 15, '2')
# 6. Pump gallery (flooded), west.
room(1, 12, 11, 41)
corridor(6, 10, 6, 12); put(6, 10, '+'); put(6, 12, '+')
fill(2, 13, 10, 40, 'W')
fill(4, 15, 8, 35, 'w')
put(11, 14, 'J')                    # pump console in the east wall
# Milestone 05 playtest pass: a dry catwalk (c) from the gallery door to the
# pump console, so it can be used without standing in eel water. The eels
# can still come close in the shallows; the water stays dangerous.
for x in range(7, 11):
    put(x, 13, 'c')
put(6, 22, '4')                     # eel
# Playtest pass: one eel, not two (electric eels are Lair-depth monsters; two
# out-of-depth eels killed XL1 crawlers on sight in the survival study).
fill(3, 37, 10, 38, 'y')            # sunken passage (drains to floor)
# 7. Containment labs: a corridor with cells behind grates.
corridor(12, 26, 46, 28)
put(11, 27, '+')
for (x0, x1) in ((14, 20), (22, 27), (31, 37), (39, 45)):
    room(x0, 20, x1, 25, floor='k')
    for x in range(x0 + 1, x1):
        put(x, 25, '#')
for (x0, x1) in ((14, 20), (22, 27), (31, 37)):
    room(x0, 29, x1, 34, floor='k')
    for x in range(x0 + 1, x1):
        put(x, 29, '#')
put(21, 26, 'H')                    # containment console
put(17, 22, '5'); put(25, 23, '6'); put(34, 22, '7')   # specimens (top)
put(42, 22, '5'); put(17, 32, 'P')                      # bottom: specimen, captive
put(25, 31, '%'); put(35, 32, '*')
# corridor from the rig workshop down to the labs
corridor(29, 19, 29, 25); put(29, 19, '+')
g[25][29] = '.'
# 8. Security archive, sealed.
room(52, 14, 67, 22)
put(52, 18, 'S')                    # sealed door from the labs side
put(60, 14, 'S')                    # sealed door from the camp side
corridor(47, 27, 51, 27); corridor(51, 18, 51, 27)
put(50, 17, 'E')                    # door console
# Milestone 05: cable trench (x) under the archive lock, junction box (b).
for y in range(19, 28):
    put(51, y, 'x')
for x in range(44, 51):
    put(x, 27, 'x')
put(51, 18, 'b')
corridor(60, 10, 60, 13); put(60, 10, '+')
put(65, 16, 'M')                    # instruction archive
put(56, 16, '*'); put(62, 20, '*'); put(58, 20, '$'); put(64, 20, '%')
# 9. Core hall.
room(42, 30, 70, 42)
corridor(48, 28, 48, 30); put(48, 30, '+')
corridor(69, 6, 69, 30); put(68, 6, '+'); put(69, 30, '+')
put(56, 36, 'O')                    # the Heartstone reactor
for (x, y) in ((53, 34), (59, 34), (53, 38), (59, 38)):
    put(x, y, 'n')
for x in range(54, 59):
    put(x, 33, 'l'); put(x, 39, 'l')
put(45, 33, '3'); put(67, 39, '3'); put(64, 33, '3')
put(66, 36, '%'); put(44, 40, '*')
# 10. Downshaft: the way on (stairs down to D:2).
room(13, 35, 31, 41)
put(17, 38, '}'); put(21, 38, ')'); put(25, 38, ']')
corridor(31, 37, 42, 37); put(31, 37, '+'); put(42, 37, '+')
fill(11, 37, 13, 38, 'y')
put(27, 40, '%')

# Escort start, memorial cache, story sight-lines, turn ticker, captive grates.
put(5, 4, 'f')
put(47, 12, 'u')
put(30, 7, 'i'); put(55, 6, 'j'); put(16, 27, 'r'); put(6, 13, 's')
put(46, 36, 'z'); put(20, 36, 'a'); put(10, 9, 'N')
for x in range(15, 20):
    put(x, 29, 'h')

rows = [''.join(r) for r in g]


def passable(c, drained=False, unsealed=False):
    if c in '.+{([})]pqgekW$%*1234567PYCfijrszaNxbc':
        return True
    if drained and c in 'wy':
        return True
    if unsealed and c == 'S':
        return True
    return False


def reach(start, **kw):
    seen = {start}
    q = deque([start])
    while q:
        x, y = q.popleft()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                n = (x + dx, y + dy)
                if n in seen or not (0 <= n[0] < W and 0 <= n[1] < H):
                    continue
                if passable(rows[n[1]][n[0]], **kw):
                    seen.add(n)
                    q.append(n)
    return seen


def find(c):
    return [(x, y) for y, r in enumerate(rows) for x, ch in enumerate(r) if ch == c]


start = find('{')[0]
r0 = reach(start)
problems = []
for c in '()[})]QLKZRJHEO':
    for (x, y) in find(c):
        near = any((x + dx, y + dy) in r0 for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        if not near and c != 'M':
            problems.append(f'{c} at {x},{y} unreachable')
mr = reach(start, unsealed=True)
m = find('M')[0]
if not any((m[0] + dx, m[1] + dy) in mr for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
    problems.append('M unreachable even unsealed')
if problems:
    print('\n'.join(problems), file=sys.stderr)
    sys.exit(1)
print('\n'.join(rows))
