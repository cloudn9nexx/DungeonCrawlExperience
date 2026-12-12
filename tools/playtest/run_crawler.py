#!/usr/bin/env python3
"""Console play tests for the crawler expansion. Usage:
  python3 tools/playtest/run_crawler.py /path/to/native/crawl-ref/source/crawl [scenario...]
Prints PASS/FAIL per check and writes screen logs to $PT_OUT (default ./pt-out).
"""
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from console import Game

CRAWL = sys.argv[1]
OUT = os.path.abspath(os.environ.get('PT_OUT', 'pt-out'))
HELPERS = os.path.abspath(os.path.join(os.path.dirname(__file__), 'helpers.lua'))
results = []


def check(name, ok, detail=''):
    results.append((name, ok))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -- ' + detail) if detail and not ok else ''))


def game(tag, **kw):
    return Game(CRAWL, os.path.join(OUT, tag), 'pt' + tag[:6],
                helpers=HELPERS, **kw)


def dump(g, tag):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, tag + '.log'), 'w') as f:
        f.write('\n\n=====\n'.join(g.log))


def inv_letter(g, pattern):
    g.keys('i')
    m = re.search(r'^\s*([a-zA-Z]) [-+#] .*' + pattern, g.text(), re.M | re.I)
    g.esc()
    return m.group(1) if m else None


def box_count(g):
    g.keys('V')
    n = len(re.findall(r'^\s*[a-zA-Z] - an? \w+ box', g.text(), re.M))
    g.esc()
    return n


def box_letter(g):
    g.keys('V')
    m = re.search(r'^\s*([a-zA-Z]) - an? \w+ box', g.text(), re.M)
    g.esc()
    return m.group(1) if m else None


def scen_firearms():
    g = game('fire', species='Human', background='Fighter', seed=101)
    g.lua('dgn.dismiss_monsters()')
    for gun in ('pistol', 'shotgun', 'auto rifle', 'plasma rifle'):
        g.wiz_item(gun); g.keys(','); g.keys('\r')
    g.keys('&H')  # full heal for set-up
    # Pistol at a single target.
    letter = inv_letter(g, 'pistol')
    check('pistol picked up', bool(letter))
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(4, 0, "orc hp:60")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    check('pistol fires at the orc', g.seen(r'(bullet|You shoot|hits the orc|misses the orc)', m))
    # Auto rifle: three rounds per action.
    g.lua('dgn.dismiss_monsters()')
    letter = inv_letter(g, 'auto rifle')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(4, 0, "orc hp:200")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    hist = g.history()
    check('auto rifle fires a burst', 'burst of bullets' in hist, hist[-600:])
    # Shotgun point blank knockback.
    g.lua('dgn.dismiss_monsters()')
    letter = inv_letter(g, 'shotgun')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(1, 0, "orc hp:200")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    check('shotgun knocks back at point blank', g.seen(r'(knocked back|knocks .* back|blast)', m))
    # Plasma pierces: two orcs in a line.
    g.lua('dgn.dismiss_monsters()')
    letter = inv_letter(g, 'plasma')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(2, 0, "orc hp:200"); pt_mons(4, 0, "orc hp:200")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    check('plasma bolt fired', g.seen(r'plasma', m))
    dump(g, 'firearms')
    g.p.close()


def scen_achievements_boxes():
    g = game('box', species='Minotaur', background='Berserker', seed=202)
    g.lua('dgn.dismiss_monsters()')
    g.wiz_item('pistol'); g.keys(','); g.keys('\r')
    letter = inv_letter(g, 'pistol')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 4); pt_mons(2, 0, "rat hp:1")')
    m = g.mark()
    for _ in range(4):
        g.keys('f'); g.keys('f')
        if g.seen(r'ACHIEVEMENT', m):
            break
    hist = g.history()
    check('first kill awards an achievement', 'ACHIEVEMENT: First Blood' in hist)
    check('firearm kill achievement', 'ACHIEVEMENT: Trigger Discipline' in hist)
    check('box drops into the pack', re.search(r'box drops out of thin air.*\n.*[a-zA-Z] - an? \w+ box', hist) is not None)
    g.pickup_all()
    box = box_letter(g)
    check('box in inventory', bool(box))
    before = box_count(g)
    g.keys('V' + (box or 'a'))
    first = g.text()
    check('box menu offers a choice', 'box: take one' in first)
    g.esc()
    m = g.mark()
    g.settle()
    check('box survives cancel', box_count(g) == before)
    g.save_and_quit()
    g.start()
    box = box_letter(g)
    check('box survives save and reload', box_count(g) == before)
    g.keys('V' + (box or 'a'))
    second = g.text()
    items = lambda t: re.findall(r'^\s*[a-z] - (.*)$', t, re.M)
    check('same contents after reload', items(first) == items(second) and items(first),
          '%r vs %r' % (items(first), items(second)))
    m2 = g.mark()
    g.keys('a'); g.keys('y'); g.settle()
    choice = g.text()
    check('chosen item goes into the pack', g.seen(r'You take .* from the box', m2))
    check('box consumed after choosing', box_count(g) == before - 1)
    # Another kill: First Blood must not be awarded again.
    g.lua('pt_floor_line(1, 0, 4); pt_mons(2, 0, "rat hp:1")')
    m = g.mark()
    for _ in range(4):
        g.keys('f'); g.keys('f')
    check('no duplicate achievement', not g.seen(r'ACHIEVEMENT: First Blood', m))
    dump(g, 'boxes')
    g.p.close()


DIRS = {(-1, -1): 'y', (0, -1): 'k', (1, -1): 'u', (-1, 0): 'h', (1, 0): 'l',
        (-1, 1): 'b', (0, 1): 'j', (1, 1): 'n'}


def lua_out(g, code, pattern):
    m = g.mark()
    g.lua(code)
    for t in g.log[m:]:
        r = re.search(pattern, t)
        if r:
            return r
    return None


def scen_settlement():
    g = game('settle', species='Octopode', background='Hunter', seed=303)
    g.lua('dgn.dismiss_monsters(); pt_place_map("crawler_region_settlement")')
    g.lua('pt_goto_mons("settler", 1)')
    m = g.mark()
    g.keys('s'); g.keys('s')  # wait a couple of turns inside
    check('region discovered on entry', g.seen(r'Region discovered: Crawler Settlement', m))
    shops = lua_out(g, 'pt_count_feat("enter_shop")', r'PT: count enter_shop (\d+)')
    check('settlement has shops', shops and int(shops.group(1)) >= 1)
    check('settlers are peaceful', not g.seen(r'settler (hits|misses)', m))
    d = lua_out(g, 'pt_dir_to("settler")', r'PT: dir (-?\d) (-?\d)')
    key = DIRS.get((int(d.group(1)), int(d.group(2)))) if d else None
    check('standing next to a settler', bool(key))
    m = g.mark()
    for _ in range(6):
        g.keys('f')                 # shoot the settler with the bow
        g.keys(key or 'h')
        g.keys('.')
        if re.search(r'Really (attack|fire)', g.text()):
            g.keys('Y')
        g.settle()
        if g.seen(r'turn on you', m):
            break
        d = lua_out(g, 'pt_dir_to("settler")', r'PT: dir (-?\d+) (-?\d+)')
        key = DIRS.get((int(d.group(1)), int(d.group(2)))) if d else key
    hist = g.history()
    check('attacking a settler turns the settlement hostile', 'The settlers turn on you' in hist, hist[-800:])
    check('shops close after betrayal', 'Shutters slam down' in hist)
    check('betrayal achievement', 'Burned Bridges' in hist)
    shops2 = lua_out(g, 'pt_count_feat("enter_shop")', r'PT: count enter_shop (\d+)')
    check('shops gone from the map', shops2 and int(shops2.group(1)) < int(shops.group(1)) if shops else False)
    g.save_and_quit(); g.start()
    shops3 = lua_out(g, 'pt_count_feat("enter_shop")', r'PT: count enter_shop (\d+)')
    check('betrayal persists after reload', shops3 and shops2 and shops3.group(1) == shops2.group(1))
    dump(g, 'settlement')
    g.p.close()


def scen_rescue():
    g = game('rescue', species='Felid', background='Wanderer', seed=404)
    g.lua('dgn.dismiss_monsters(); pt_place_map("crawler_region_raider_camp")')
    g.lua('pt_dismiss("desperate crawler"); pt_dismiss("raider chief")')
    g.lua('pt_goto_mons("captive crawler", 2)')
    m = g.mark()
    g.keys('s'); g.keys('s')
    hist = g.history()
    check('raider camp region discovered', 'Region discovered: Raider Camp' in hist)
    check('bars wrenched open', 'You wrench the bars open' in hist, hist[-500:])
    check('captive thanks you', re.search(r"I owe you|make my own way", hist) is not None)
    check('rescue achievement', 'Not Today' in hist)
    dump(g, 'rescue')
    g.p.close()


def scen_descent():
    g = game('descent', species='Merfolk', background='Brigand', seed=505)
    for depth in range(1, 9):
        g.lua('dgn.dismiss_monsters(); pt_goto_feat("stone_stairs_down_i")')
        g.keys('>')
        g.settle(0.8)
        g.keys('s')
    hist = g.history()
    interventions = len(re.findall(r'System: ', hist))
    print('   System lines seen in descent: %d' % interventions)
    lvl = re.search(r'You are on level (\d+) of the Dungeon', hist)
    check('descended at least 5 floors by stairs', lvl and int(lvl.group(1)) >= 6, g.text()[-300:])
    check('System spoke during descent', interventions > 0)
    dump(g, 'descent')
    with open(os.path.join(OUT, 'descent-messages.txt'), 'w') as f:
        f.write(hist)
    g.p.close()


SCENARIOS = {'firearms': scen_firearms, 'boxes': scen_achievements_boxes,
             'settlement': scen_settlement, 'rescue': scen_rescue, 'descent': scen_descent}

if __name__ == '__main__':
    names = sys.argv[2:] or list(SCENARIOS)
    for n in names:
        print('== ' + n)
        SCENARIOS[n]()
    bad = [n for n, ok in results if not ok]
    print('%d checks, %d failed' % (len(results), len(bad)))
    sys.exit(1 if bad else 0)
