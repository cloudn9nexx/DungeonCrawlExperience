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
    """Inventory letter of the first item whose name matches a Lua pattern."""
    r = lua_out(g, 'pt_inv("%s")' % pattern, r'PT: inv (\S+)')
    return r.group(1) if r and r.group(1) != 'none' else None


DIRS = {(-1, -1): 'y', (0, -1): 'k', (1, -1): 'u', (-1, 0): 'h', (1, 0): 'l',
        (-1, 1): 'b', (0, 1): 'j', (1, 1): 'n'}


def lua_out(g, code, pattern):
    """Newest match of pattern after running code (the Lua console keeps
    older output on screen, so earlier matches are stale)."""
    m = g.mark()
    g.lua(code)
    for t in reversed(g.log[m:]):
        r = list(re.finditer(pattern, t))
        if r:
            return r[-1]
    return None


def box_letter(g, pat='Box'):
    return inv_letter(g, pat)


def box_count(g, pat='Box'):
    r = lua_out(g, 'pt_inv_count("%s")' % pat, r'PT: invcount (\d+)')
    return int(r.group(1)) if r else -1


def walk(g, d, n=1):
    """Ordinary movement keys (attacks when something is in the way)."""
    key = DIRS[d]
    for _ in range(n):
        t = g.keys(key)
        if re.search(r'Really (attack|walk)|\(y/n\)', t):
            g.keys('y')
        answer_prompts(g)


def answer_prompts(g):
    """Level-up interruptions: --more-- and the attribute choice. Only the
    newest message line counts: answered prompts stay on screen."""
    for _ in range(8):
        lines = [l for l in g.text().splitlines() if l.strip()]
        last = lines[-1] if lines else ''
        if 'Increase (S)trength' in last:
            g.keys('S')
        elif re.search(r'Really (attack|walk|fire)', last):
            g.keys('y')
        elif '--more--' in last:
            g.keys('\r')
        else:
            break


def dir_of(g, code):
    r = lua_out(g, code, r'PT: (?:dir|edge) (-?\d+) (-?\d+)')
    return (int(r.group(1)), int(r.group(2))) if r else None


def in_safe_room(g):
    r = lua_out(g, 'pt_safe_here()', r'PT: safe (\w+)')
    return bool(r) and r.group(1) == 'true'


def go_to_guide(g):
    return dir_of(g, 'pt_goto_like("guide")')


def safe_door(g):
    r = lua_out(g, 'pt_safe_door()', r'PT: door (-?\d+) (-?\d+) out (-?\d+) (-?\d+)')
    if not r:
        return None, None
    v = [int(x) for x in r.groups()]
    return (v[0], v[1]), (v[2], v[3])


def scen_firearms():
    g = game('fire', species='Human', background='Fighter', seed=101)
    g.lua("pt_clear()")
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
    g.lua("pt_clear()")
    letter = inv_letter(g, 'auto rifle')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(4, 0, "orc hp:200")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    hist = g.history()
    check('auto rifle fires a burst', 'burst of bullets' in hist, hist[-600:])
    # Shotgun point blank knockback.
    g.lua("pt_clear()")
    letter = inv_letter(g, 'shotgun')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(1, 0, "orc hp:200")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    check('shotgun knocks back at point blank', g.seen(r'(knocked back|knocks .* back|blast)', m))
    # Plasma pierces: two orcs in a line.
    g.lua("pt_clear()")
    letter = inv_letter(g, 'plasma')
    g.wield(letter or 'a')
    g.lua('pt_floor_line(1, 0, 6); pt_mons(2, 0, "orc hp:200"); pt_mons(4, 0, "orc hp:200")')
    m = g.mark()
    g.keys('f'); g.keys('f')
    check('plasma bolt fired', g.seen(r'plasma', m))
    dump(g, 'firearms')
    g.p.close()


def scen_settlement():
    g = game('settle', species='Octopode', background='Hunter', seed=303)
    g.lua('pt_clear(); pt_place_map("crawler_region_settlement")')
    g.lua('pt_goto_mons("settler", 1)')
    m = g.mark()
    g.keys('s'); g.keys('s')  # wait a couple of turns inside
    check('region discovered on entry', g.seen(r'Location discovered: Crawler Settlement', m))
    shops = lua_out(g, 'pt_count_feat("enter_shop")', r'PT: count enter_shop (\d+)')
    check('settlement has shops', shops and int(shops.group(1)) >= 1)
    check('settlers are peaceful', not g.seen(r'settler (hits|misses)', m))
    d = lua_out(g, 'pt_dir_to("settler")', r'PT: dir (-?\d) (-?\d)')
    key = DIRS.get((int(d.group(1)), int(d.group(2)))) if d else None
    check('standing next to a settler', bool(key))
    m = g.mark()
    for _ in range(10):
        g.lua('pt_goto_mons("settler", 1)')   # keep up with a wandering settler
        d = lua_out(g, 'pt_dir_to("settler")', r'PT: dir (-?\d+) (-?\d+)')
        key = DIRS.get((int(d.group(1)), int(d.group(2)))) if d else key
        g.keys('f')                 # shoot the settler with the bow
        g.keys(key or 'h')
        g.keys('.')
        if re.search(r'Really (attack|fire)', g.text()):
            g.keys('Y')
        g.settle()
        if g.seen(r'turn on you', m):
            break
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
    g.lua('pt_clear(); pt_place_map("crawler_region_raider_camp")')
    g.lua('pt_dismiss("desperate crawler"); pt_dismiss("raider chief")')
    g.lua('pt_goto_mons("captive crawler", 2)')
    m = g.mark()
    g.keys('s'); g.keys('s')
    hist = g.history()
    check('raider camp region discovered', 'Location discovered: Raider Camp' in hist)
    check('bars wrenched open', 'You wrench the bars open' in hist, hist[-500:])
    check('captive thanks you', re.search(r"I owe you|make my own way", hist) is not None)
    check('rescue achievement', 'Not Today' in hist)
    dump(g, 'rescue')
    g.p.close()


def open_box_at_guide(g, box):
    d = go_to_guide(g)
    inside = in_safe_room(g)
    m = g.mark()
    t = g.keys('V' + (box or 'a'))
    if re.search(r'Open all|\(y/n\)|\[y', t):
        g.keys('n')
    g.settle(1.0)
    return inside, g.history()


def scen_boxes():
    g = game('box', species='Human', background='Fighter', seed=202)
    g.lua('pt_clear(); pt_floor_line(1, 0, 3); pt_mons(1, 0, "rat hp:1")')
    walk(g, (1, 0))
    hist = g.history()
    check('first kill: First Blood', 'ACHIEVEMENT: First Blood' in hist, hist[-600:])
    check('first kill pays a Bronze Adventurer Box',
          'awards you a Bronze Adventurer Box' in hist)
    box = box_letter(g, 'Bronze Adventurer Box')
    check('box is in the pack', bool(box))
    m = g.mark()
    g.keys('V' + (box or 'a'))
    check('box will not open outside a safe room', g.seen('only open inside a safe room', m))
    g.esc()
    m = g.mark()
    g.keys('d')
    for _ in range(4):                      # find the box's category page
        if re.search(r'^\s*%s - .*Box' % (box or 'a'), g.text(), re.M):
            break
        g.keys('\t')
    g.keys(box or 'a'); g.keys('\r')
    check('box cannot be dropped', g.seen('bound to you', m), g.text())
    g.esc(2)
    check('box still held after the drop attempt', box_count(g) == 1)
    g.save_and_quit(); g.start()
    box = box_letter(g, 'Bronze Adventurer Box')
    check('unopened box survives save and reload', bool(box))
    inside, hist = open_box_at_guide(g, box)
    check('guide stands inside a safe room', inside)
    after = hist.split('You open the Bronze Adventurer Box')
    check('box opens inside the safe room', len(after) > 1, hist[-800:])
    got = re.findall(r'You (?:take|find|receive|learn) ', after[-1]) if len(after) > 1 else []
    check('opening delivers the whole contents (2+ things)', len(got) >= 2, after[-1][:600] if len(after) > 1 else '')
    check('no pick-one menu', 'take one' not in hist)
    check('box gone once emptied', box_count(g) == 0)
    # Another kill: First Blood is not repeated.
    g.lua('pt_floor_line(1, 0, 3); pt_mons(1, 0, "rat hp:1")')
    m = g.mark()
    walk(g, (1, 0))
    check('no duplicate First Blood', g.history().count('ACHIEVEMENT: First Blood') == 1)
    dump(g, 'boxes')
    g.p.close()


def scen_fullpack():
    g = game('full', species='Human', background='Fighter', seed=212)
    g.lua("pt_clear()")
    # Fill the pack with ordinary items (set-up).
    for i in range(52):
        g.keys('&%'); g.line(['dagger', 'club', 'whip', 'spear'][i % 4]); g.esc()
        g.keys(',')
        if 'Pick up what' in g.text():
            g.keys(','); g.keys('\r')
        if re.search(r'can.t carry|no room|pack is full', g.text(), re.I):
            break
        g.settle(0.2)
    g.lua('pt_floor_line(1, 0, 3); pt_mons(1, 0, "rat hp:1")')
    walk(g, (1, 0))
    hist = g.history()
    check('gear slots full', "can't carry that many" in hist)
    box = box_letter(g, 'Bronze Adventurer Box')
    check('box still arrives with full gear slots (boxes are not gear)', bool(box), hist[-500:])
    inside, hist = open_box_at_guide(g, box)
    check('contents that do not fit stay in the box', re.search(r"won't fit in your pack", hist) is not None, hist[-600:])
    check('opened box shows what is waiting', bool(box_letter(g, 'opened Bronze Adventurer Box %(%d+ waiting%)')))
    g.save_and_quit(); g.start()
    check('waiting contents survive reload', bool(box_letter(g, 'opened Bronze Adventurer Box %(%d+ waiting%)')))
    dump(g, 'fullpack')
    g.p.close()


def scen_saferoom():
    g = game('safe', species='Human', background='Fighter', seed=606)
    g.lua("pt_clear()")
    door, out = safe_door(g)
    check('a safe room with a door exists on the first map', door is not None)
    check('standing inside it', in_safe_room(g))
    if not door:
        dump(g, 'saferoom'); g.p.close(); return
    walk(g, door)              # opens the door
    walk(g, door)              # onto the doorway
    walk(g, out)               # outside
    check('stepped outside', not in_safe_room(g))
    hist0 = g.history()
    g.lua('pt_mons(%d, %d, "orc")' % (3 * out[0], 3 * out[1]))
    g.keys('s')
    back = (-out[0], -out[1])
    walk(g, back)              # doorway (protected), pursued
    walk(g, (-door[0], -door[1]))
    check('back inside while pursued', in_safe_room(g))
    m = g.mark()
    for _ in range(6):
        g.keys('s')
    hist = g.history()
    tail = hist[len(hist0):] if hist.startswith(hist0[:200]) else hist[-1500:]
    r = lua_out(g, 'local m = pt_find_like("orc"); local px, py = you.pos(); '
                   'crawl.mpr("PT: orcsafe " .. tostring(m and dgn.fprop_at(px + m.x, py + m.y, 8388608)))',
                r'PT: orcsafe (\w+)')
    check('the orc stays outside', r and r.group(1) == 'false', r.group(0) if r else 'no orc')
    check('the orc cannot hurt you inside', not re.search(r'orc (hits|bites) you', tail), tail[-400:])
    # From the doorway, an attack on the orc outside is refused.
    walk(g, door)
    od = dir_of(g, 'pt_dir_to("orc")')
    if not od or max(abs(od[0]), abs(od[1])) != 1:
        g.lua('pt_mons(%d, %d, "goblin")' % out)
        od = out
    m = g.mark()
    walk(g, od)
    check('cannot attack out of the safe room', g.seen(r"won't let you harm", m), g.text())
    check('no automatic refill on entry', 'fully restored' not in hist)
    # Facilities: the bed is a real service (refuses when not tired).
    bd = dir_of(g, 'pt_goto_marker("bed")')
    m = g.mark()
    if bd:
        walk(g, bd)
    check('the bed responds', g.seen(r"not tired|lie down", m), g.text())
    g.esc(2)
    gd = go_to_guide(g)
    m = g.mark()
    if gd:
        walk(g, gd)
    t = g.text()
    check('the guide talks', g.seen(r'[Gg]uide', m), t)
    g.esc(3)
    dump(g, 'saferoom')
    g.p.close()


def scen_skills():
    g = game('skill', species='Human', background='Fighter', seed=707)
    r = lua_out(g, 'pt_goto_item("potion of %u")', r'PT: on item .*potion of ([A-Z][\w ]+)')
    check('a skill potion lies somewhere on Floor 1', r is not None)
    if r:
        sk = r.group(1).strip()
        b = lua_out(g, 'pt_base("%s")' % sk, r'PT: base ([\d.]+)')
        g.pickup_all()
        letter = inv_letter(g, 'potion of ' + sk)
        m = g.mark()
        g.keys('q' + (letter or 'a'))
        a = lua_out(g, 'pt_base("%s")' % sk, r'PT: base ([\d.]+)')
        check('skill potion raises %s by 1' % sk,
              a and b and float(a.group(1)) >= float(b.group(1)) + 0.95,
              '%s -> %s' % (b and b.group(1), a and a.group(1)))
    dump(g, 'skills')
    g.p.close()


def scen_brawler():
    g = game('brawl', species='Human', background='Monk', seed=808)
    g.keys('w-'); g.settle()                 # fight with bare hands
    g.lua('pt_clear(); pt_floor_line(1, 0, 3); pt_mons(1, 0, "ogre hp:1")')
    walk(g, (1, 0))
    hist = g.history()
    check('unarmed kill of a stronger foe: Punching Up', 'ACHIEVEMENT: Punching Up' in hist, hist[-600:])
    check('reward is a Gold Unarmed Box', 'Gold Unarmed Box' in hist)
    box = box_letter(g, 'Gold Unarmed Box')
    inside, hist = open_box_at_guide(g, box)
    check('Brawler ring delivered', 'ring of the Brawler' in hist, hist[-800:])
    ring = inv_letter(g, 'ring of the Brawler')
    b = lua_out(g, 'pt_skill("Unarmed Combat")', r'PT: skill ([\d.]+)')
    g.keys('P' + (ring or 'a'))
    if re.search(r'Which hand|left|right', g.text()):
        g.keys('<')
    g.settle()
    a = lua_out(g, 'pt_skill("Unarmed Combat")', r'PT: skill ([\d.]+)')
    check('ring adds +3 Unarmed Combat while worn',
          a and b and abs(float(a.group(1)) - float(b.group(1)) - 3.0) < 0.05,
          '%s -> %s' % (b and b.group(1), a and a.group(1)))
    g.keys('R' + (ring or 'a')); g.settle(1.0); answer_prompts(g); g.esc()
    c = lua_out(g, 'pt_skill("Unarmed Combat")', r'PT: skill ([\d.]+)')
    check('bonus goes when the ring comes off', c and b and c.group(1) == b.group(1))
    dump(g, 'brawler')
    g.p.close()


def scen_trap():
    g = game('trap', species='Human', background='Fighter', seed=909)
    g.lua("pt_clear()")
    g.wiz_item('spike trap kit'); g.pickup_all()
    kit = inv_letter(g, 'spike trap kit')
    check('trap kit in pack', bool(kit))
    g.lua('pt_corridor(8)')
    m = g.mark()
    g.keys('V' + (kit or 'a'))
    check('trap set at your feet', g.seen('You set a spike trap', m))
    walk(g, (-1, 0))
    g.lua('pt_mons(5, 0, "goblin hp:4")')
    m = g.mark()
    for _ in range(8):
        g.keys('s')
        if g.seen('ACHIEVEMENT', m):
            break
    hist = g.history()
    check('spikes hit the goblin', 'Spikes burst up through the goblin' in hist, hist[-800:])
    check('trap kill credited: Engineered Casualty', 'Engineered Casualty' in hist)
    check('trap kill pays an Engineering box', 'Engineering Box' in hist)
    dump(g, 'trap')
    g.p.close()


def scen_companion():
    g = game('pet', species='Human', background='Fighter', seed=1001)
    g.lua("pt_clear()")
    for _ in range(3):
        g.wiz_item('bonding treat'); g.pickup_all()
    treat = inv_letter(g, 'bonding treat')
    check('treat bags merge into one stack of uses', inv_letter(g, 'bonding treats %(3%)') is not None)
    check('treats in pack', bool(treat))
    g.lua('pt_floor_line(1, 0, 4); local m = pt_mons(1, 0, "jackal"); m.set_hp(1)')
    m = g.mark()
    for _ in range(3):
        g.keys('V' + (treat or 'a'))
        g.settle()
        if g.seen(r'decides you.re its|ACHIEVEMENT: Not Alone', m):
            break
    hist = g.history()
    check('hostile jackal calmed first', re.search(r'stops fighting|takes the treat warily', hist) is not None, hist[-800:])
    check('jackal bonded', 'ACHIEVEMENT: Not Alone' in hist)
    m = g.mark()
    g.keys('V' + (treat or 'a')); g.settle()
    check('feeding the companion heals it', g.seen('wolfs down the treat', m), g.text())
    lvl = lua_out(g, 'pt_prop("jackal", "dce_pet_level")', r'PT: prop (\S+)')
    check('companion starts at level 1', lvl and lvl.group(1) == '1')
    # Companion fights: several rats near it.
    xl0 = lua_out(g, 'crawl.mpr("PT: xp " .. you.xl)', r'PT: xp (\d+)')
    for i in range(6):
        g.lua('pt_mons(3, 0, "rat")')
        for _ in range(8):
            g.keys('s')
    lvl2 = lua_out(g, 'pt_prop("jackal", "dce_pet_level")', r'PT: prop (\S+)')
    check('companion advances by fighting', lvl2 and lvl2.group(1) not in ('1', 'none'), lvl2.group(0) if lvl2 else '')
    # Carrier.
    g.wiz_item('companion carrier'); g.pickup_all()
    car = inv_letter(g, 'companion carrier')
    g.lua('pt_goto_like("jackal")')
    m = g.mark()
    g.keys('V' + (car or 'a'))
    check('companion goes into the carrier', g.seen('into the carrier', m), g.text())
    g.lua('pt_goto_feat("stone_stairs_down_i")')
    g.keys('>'); g.settle(1.0)
    m = g.mark()
    g.keys('V' + (car or 'a')); g.settle(1.0)
    hist = g.history()
    check('companion released after taking stairs', 'bounds out' in hist, g.text())
    dump(g, 'companion')
    g.p.close()


def scen_arena():
    g = game('arena', species='Human', background='Fighter', seed=1101)
    g.lua('pt_clear(); pt_place_map("dce_challenge_pit"); you.set_xl(18)')
    g.wiz_item('great sword'); g.pickup_all()
    g.wield(inv_letter(g, 'great sword') or 'a')
    g.keys('&H')
    d = dir_of(g, 'pt_goto_marker("pylon")')
    check('pylon found', d is not None)
    m = g.mark()
    walk(g, d)
    if 'Accept' in g.text():
        g.keys('y')
    g.settle()
    check('challenge accepted, challengers appear', g.seen('burst', m) or 'burst' in g.history()[-600:], g.text())
    for _ in range(60):
        g.keys('\t')
        if re.search(r'Wave \d survived', g.history()[-400:]):
            break
        g.settle(0.1)
    hist = g.history()
    check('surviving the wave pays out', re.search(r'Wave 1 survived', hist) is not None, hist[-600:])
    check('a harder wave is offered', 'harder wave' in hist)
    dump(g, 'arena')
    g.p.close()


def scen_districts():
    g = game('dist', species='Human', background='Fighter', seed=505)
    hist = g.history()
    check('arrival names Floor 1, district 1', re.search(r'Floor 1, district 1 of 3', hist) is not None, hist[-600:])
    check('HUD shows the district', re.search(r'F1 \w', g.text()) is not None, g.text())
    check('neighborhood boss announced on arrival', 'neighborhood boss' in hist)
    mons = lua_out(g, 'pt_mons_list()', r'PT: m end')
    names = ' '.join(re.findall(r'PT: m (.*)', '\n'.join(g.log[-3:])))
    print('   D:1 population: ' + names[:300])
    hd = lua_out(g, 'pt_max_hd()', r'PT: maxhd (\d+)')
    check('Floor 1 first map: residents HD 2 or less', hd is not None and int(hd.group(1)) <= 2,
          hd.group(0) if hd else 'none')
    bh = lua_out(g, 'pt_max_hd()', r'PT: bosshd (\d+)')
    check('Floor 1 first boss is a tougher local (HD 4 or less)', bh is not None and 0 < int(bh.group(1)) <= 4,
          bh.group(0) if bh else 'none')
    # Neighborhood boss: weakened as set-up; the kill is an ordinary attack.
    bd = dir_of(g, 'pt_boss(true)')
    check('boss present', bd is not None)
    for _ in range(10 if bd else 0):           # armour can turn a blow
        walk(g, bd)
        if 'Bronze Boss Box' in g.text() or 'district is yours' in g.text():
            break
        bd = dir_of(g, 'pt_boss(false)') or bd
    hist = g.history()
    check('boss kill: Bronze Boss box', 'Bronze Boss Box' in hist, hist[-800:])
    check('district cleared message', 'no more residents will arrive' in hist)
    for i in range(2):
        g.lua('pt_clear(); pt_goto_feat("stone_stairs_down_i")')
        g.keys('>'); g.settle(1.0)
    hist = g.history()
    check('second and third maps are districts of Floor 1', re.search(r'Floor 1, district 3 of 3', hist) is not None, hist[-600:])
    g.lua('pt_goto_feat("stone_stairs_down_i")'); g.keys('s')
    hist = g.history()
    check('finding the floor descent: Way Down', 'ACHIEVEMENT: Way Down' in hist, hist[-600:])
    g.keys('>'); g.settle(1.0)
    hist = g.history()
    check('floor transition announced', re.search(r'Floor 2, district 1', hist) is not None, hist[-800:])
    g.save_and_quit(); g.start()
    check('district survives reload', re.search(r'F2 \w', g.text()) is not None, g.text())
    g.keys('<'); g.settle(1.0)
    g.lua('pt_goto_feat("stone_stairs_up_i")'); g.keys('<'); g.settle(1.0)
    g.lua('pt_goto_feat("stone_stairs_up_i")'); g.keys('<'); g.settle(1.0)
    r = lua_out(g, 'pt_boss(false)', r'PT: (no boss|boss .*)')
    check('cleared district stays cleared after reload (boss gone)', r and r.group(1) == 'no boss', r.group(0) if r else '')
    dump(g, 'districts')
    g.p.close()


def spells(g):
    r = lua_out(g, 'pt_spells()', r'PT: spells \[(.*)\]')
    return [x for x in r.group(1).split(',') if x] if r else None


def wear(g, letter):
    g.keys('P'); g.settle()
    g.keys(letter or 'a'); g.settle(1.0)
    if 'Put on or remove' in g.text():
        g.keys('\r'); g.settle(1.0)
    answer_prompts(g); g.esc()


def remove(g, letter):
    g.keys('R'); g.settle()
    g.keys(letter or 'a'); g.settle(1.0)
    if re.search(r'Remove which|Put on or remove', g.text()):
        g.keys('\r'); g.settle(1.0)
    answer_prompts(g); g.esc()


def scen_magic():
    """Magic path: a spell kill of a stronger foe pays a Gold Magic box:
    a tome (learned for good when picked up), a spell scroll (one cast) and a
    ring that lends a spell only while worn."""
    g = game('magic', species='Human', background='Conjurer', seed=1201)
    g.lua('pt_clear(); pt_floor_line(1, 0, 4); pt_mons(3, 0, "ogre hp:1")')
    g.keys('z'); g.keys('a'); g.settle()
    if re.search(r'Aiming|target|Press', g.text()):
        g.keys('.')
    g.settle(); answer_prompts(g)
    hist = g.history()
    check('spell kill of a stronger foe: Gold Magic Box', 'Gold Magic Box' in hist, hist[-700:])
    box = box_letter(g, 'Gold Magic Box')
    before = spells(g) or []
    inside, hist = open_box_at_guide(g, box)
    answer_prompts(g); g.esc()
    opened = spells(g) or []
    check('tome learned for good on pickup', 'tome crumbles' in hist and inv_letter(g, 'tome of') is None, hist[-500:])
    check('box knowledge adds spells', len(opened) >= len(before) + 1, '%r -> %r' % (before, opened))
    scroll = inv_letter(g, 'scrolls? of %u')
    ring = inv_letter(g, 'ring of %u')
    check('spell scroll and spell ring delivered', bool(scroll and ring), '%s %s' % (scroll, ring))
    pre = lua_out(g, 'pt_inv("scrolls? of %u")', r'PT: inv (.*)')
    g.keys('r'); g.settle(); g.keys(scroll or 'a'); g.settle(1.0)
    if re.search(r'Aiming|target|Press|Direction', g.text()):
        g.keys('.'); g.settle()
    answer_prompts(g); g.esc()
    post = lua_out(g, 'pt_inv("scrolls? of %u")', r'PT: inv (.*)')
    check('reading uses up one spell scroll', pre and post and pre.group(1).strip() != post.group(1).strip(),
          '%s / %s' % (pre and pre.group(1), post and post.group(1)))
    check('spell scroll teaches nothing', (spells(g) or []) == opened, repr(spells(g)))
    wear(g, ring)
    g.keys('s'); g.settle()
    worn = spells(g) or []
    check('worn ring lends its spell', len(worn) == len(opened) + 1, '%r -> %r' % (opened, worn))
    remove(g, ring)
    g.keys('s'); g.settle()
    off = spells(g) or []
    check('removing the ring takes the lent spell away', off == opened, '%r' % off)
    g.save_and_quit(); g.start()
    check('learned spells survive reload', (spells(g) or []) == opened)
    dump(g, 'magic')
    g.p.close()


def scen_scavenger():
    g = game('scav', species='Human', background='Fighter', seed=1301)
    g.lua('pt_clear(); pt_corridor(8)')
    corpse = None
    for _ in range(6):                       # corpses aren't guaranteed
        g.lua('pt_mons(1, 0, "goblin hp:1")')
        for _ in range(4):
            walk(g, (1, 0))
            if not lua_out(g, 'crawl.mpr("PT: st" .. (pt_find_like("goblin") and "ALIVE" or "DEAD"))', r'PT: stALIVE'):
                break
        corpse = lua_out(g, 'pt_corpse_near(4)', r'PT: corpse (\S+)')
        if corpse and corpse.group(1) != 'none':
            break
    check('a kill left a corpse', corpse and corpse.group(1) != 'none')
    walk(g, (-1, 0))
    hist = g.history()
    g.lua('pt_mons(6, 0, "jackal att:good_neutral")')
    m = g.mark()
    for _ in range(10):
        g.keys('s')
        if 'devours' in g.text():
            break
    hist = g.history()
    check('a scavenger devours the abandoned corpse', 'devours the goblin corpse' in hist, hist[-600:])
    dump(g, 'scavenger')
    g.p.close()


def _block(g, code, token):
    """Run Lua that prints "PT: <token> ..." lines; return the newest block."""
    g.lua('crawl.mpr("PT: BEGIN")'); g.lua(code)
    h = g.history()
    at = h.rfind('PT: BEGIN')
    if at < 0:
        raise RuntimeError('PT block for %s scrolled out of the message history' % token)
    h = h[at:]
    return [x.strip() for x in re.findall(r'PT: %s ([^;\n]*)' % token, h)]


def world_graph(g):
    maps, links, here = {}, [], None
    for l in _block(g, 'pt_world()', 'W'):
        p = l.split()
        if p[0] == 'M':
            maps[int(p[1])] = dict(floor=int(p[2]), dist=p[3], flags=int(p[4]), tier=int(p[5]))
        elif p[0] == 'L':
            links.append((int(p[1]), int(p[2]), int(p[3])))
        elif p[0] == 'H':
            here = int(p[1])
    return maps, links, here


def map_here(g):
    r = _block(g, 'pt_here()', 'W')
    return int(r[-1].split()[1]) if r else None


def links_here(g):
    out = {}
    for l in _block(g, 'pt_links()', 'K'):
        p = l.split()
        if len(p) == 3:
            out[p[0]] = (int(p[1]), int(p[2]))
    return out


def player_pos(g):
    r = _block(g, 'local x, y = you.pos() crawl.mpr("PT: P " .. x .. " " .. y)', 'P')
    return tuple(int(v) for v in r[-1].split()) if r else None


LINK_DESCENT = 5
WMAP_OPTIONAL, WMAP_BOSS = 2, 1


def scen_world():
    """Floor 1 world graph: connected, at least two independent loops,
    settlement and scrapyard, optional side locations, two sealed
    stairwells; every passage leads to its partner entrance and back."""
    for seed in (5, 17, 29):
        g = game('world%d' % seed, seed=seed)
        maps, links, here = world_graph(g)
        f1 = {m for m, v in maps.items() if v['floor'] == 1}
        l1 = [(a, b, k) for a, b, k in links if a in f1 and b in f1 and k != LINK_DESCENT]
        adj = {m: set() for m in f1}
        for a, b, k in l1:
            adj[a].add(b); adj[b].add(a)
        seen, stack = {0}, [0]
        while stack:
            for o in adj[stack.pop()]:
                if o not in seen:
                    seen.add(o); stack.append(o)
        dists = {maps[m]['dist'] for m in f1}
        loops = len(l1) - len(f1) + 1
        down = [a for a, b, k in links if k == LINK_DESCENT and a in f1]
        opt = [m for m in f1 if maps[m]['flags'] & WMAP_OPTIONAL]
        check('seed %d: Floor 1 has %d maps in %d districts, all connected' % (seed, len(f1), len(dists)),
              seen == f1 and len(dists) >= 6 and len(f1) >= 12, '%s %s' % (sorted(seen), sorted(dists)))
        check('seed %d: at least two independent loops (%d)' % (seed, loops), loops >= 2)
        check('seed %d: settlement and scrapyard present' % seed, {'settlement', 'scrapyard'} <= dists, str(dists))
        check('seed %d: two optional side locations, one tier 3' % seed,
              len(opt) == 2 and any(maps[m]['tier'] == 3 for m in opt), str([(m, maps[m]) for m in opt]))
        check('seed %d: two stairwells down from Floor 1' % seed, len(set(down)) == 2, str(down))
        check('seed %d: one neighborhood boss map per district' % seed,
              all(sum(1 for m in f1 if maps[m]['dist'] == d and maps[m]['flags'] & WMAP_BOSS) == 1 for d in dists))
        # Walk every passage: depth-first, returning through the same one.
        errors, bad_return, visited, sealed = [], [], {0}, []
        g.lua('pt_clear()')
        start = links_here(g)
        check('seed %d: arrival shaft on the first map, crawler on it' % seed,
              'S' in start and player_pos(g) == start['S'], '%s %s' % (start.get('S'), player_pos(g)))

        def take(key, pos):
            g.lua('pt_moveto(%d, %d)' % pos)
            g.keys('>'); g.settle(0.6); answer_prompts(g)
            g.lua('pt_clear()')

        def visit(m, depth=0):
            here_links = links_here(g)
            for key, pos in here_links.items():
                if key[0] == 'D' and not sealed:
                    g.lua('pt_moveto(%d, %d)' % pos)
                    mk = g.mark()
                    g.keys('>'); g.settle(0.6)
                    now = map_here(g)
                    sealed.append(now == m and g.seen(r'sealed', mk))
            for key, pos in sorted(here_links.items()):
                if key[0] != 'L':
                    continue
                a, b, k = links[int(key[1:])]
                other = b if a == m else a
                if other in visited:
                    continue
                visited.add(other)
                take(key, pos)
                now = map_here(g)
                arrive = links_here(g).get(key)
                if now != other or player_pos(g) != arrive:
                    errors.append('%s: map %s not %d, pos %s vs %s' % (key, now, other, player_pos(g), arrive))
                    return
                visit(other, depth + 1)
                if errors:
                    return
                take(key, links_here(g)[key])
                back = map_here(g)
                if back != m or player_pos(g) != pos:
                    bad_return.append('%s back to %s at %s, wanted %d at %s' % (key, back, player_pos(g), m, pos))
        visit(0)
        hist = g.history()
        errors += re.findall(r'(Fatal lua error[^\n]*|Builder VETO[^\n]*|ERROR in[^\n]*)', hist)
        check('seed %d: every Floor 1 map reached through passages (%d/%d)' % (seed, len(visited), len(f1)),
              visited == f1 and not errors, ' | '.join(errors)[:600])
        check('seed %d: every passage returns to its own entrance' % seed, not bad_return, ' | '.join(bad_return)[:600])
        check('seed %d: a stairwell down is sealed and the crawler stays' % seed, sealed == [True], str(sealed))
        dump(g, 'world%d' % seed)
        g.p.close()


def scen_gensweep():
    """Generate every map D:1-15 for several seeds by taking the stairs;
    no Lua or builder errors, and the districts vary between games."""
    seen, errors = {}, []
    for seed in (5, 17, 29, 41):
        g = game('gen%d' % seed, species='Human', background='Fighter', seed=seed)
        g.lua('pt_clear()')
        for depth in range(1, 16):
            hist = g.history()
            for e in re.findall(r'(Fatal lua error[^\n]*\n[^\n]*|Builder VETO[^\n]*|ERROR in[^\n]*)', hist):
                errors.append('seed %d D:%d: %s' % (seed, depth, e.strip()))
            for f, n, name in re.findall(r'Floor (\d+), district (\d) of 3: ([^.\n]+)\.', hist):
                seen.setdefault(name.strip(), set()).add(int(f))
            if depth == 15:
                break
            g.lua('pt_clear(); pt_goto_feat("stone_stairs_down_i")')
            g.keys('>'); g.settle(0.5)
            answer_prompts(g)
        g.p.close()
    for name in sorted(seen):
        print('   %-24s floors %s' % (name, sorted(seen[name])))
    check('no Lua or builder errors while generating D:1-15 (4 seeds)', not errors, ' | '.join(sorted(set(errors)))[:900])
    check('at least 12 different districts across 4 games', len(seen) >= 12, str(len(seen)))


def scen_explorestop():
    """Ordinary auto-explore with a box waiting stops inside the first safe
    room it walks into, so the box can be opened there."""
    g = game('expl', species='Human', background='Fighter', seed=707)
    g.lua('pt_clear(); pt_floor_line(1, 0, 3); pt_mons(1, 0, "rat hp:1")')
    walk(g, (1, 0))
    check('a box is waiting', bool(box_letter(g, 'Bronze Adventurer Box')))
    stopped = None
    for _ in range(80):
        g.lua('pt_clear()')
        t = g.keys('o'); g.settle(0.3)
        answer_prompts(g)
        if 'open your reward boxes here' in g.text():
            stopped = in_safe_room(g)
            break
        if re.search(r'Done exploring|explored', g.text()):
            break
    check('auto-explore stops inside a safe room when a box waits', stopped is True, str(stopped))
    dump(g, 'explorestop')
    g.p.close()


SCENARIOS = {'firearms': scen_firearms, 'boxes': scen_boxes, 'fullpack': scen_fullpack,
             'saferoom': scen_saferoom, 'skills': scen_skills, 'brawler': scen_brawler,
             'trap': scen_trap, 'companion': scen_companion, 'arena': scen_arena,
             'districts': scen_districts, 'magic': scen_magic, 'scavenger': scen_scavenger, 'settlement': scen_settlement, 'rescue': scen_rescue,
             'gensweep': scen_gensweep, 'world': scen_world, 'explorestop': scen_explorestop}

if __name__ == '__main__':
    names = sys.argv[2:] or list(SCENARIOS)
    for n in names:
        print('== ' + n)
        SCENARIOS[n]()
    bad = [n for n, ok in results if not ok]
    print('%d checks, %d failed' % (len(results), len(bad)))
    sys.exit(1 if bad else 0)
