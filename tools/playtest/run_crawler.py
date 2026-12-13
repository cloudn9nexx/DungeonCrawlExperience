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


def recent(g):
    """Just the message log from the character dump (the dump's tail is
    notes and level lists, not messages)."""
    h = g.history()
    i = h.find('Message History')
    if i < 0:
        return h
    j = h.find('\nNotes\n', i)
    return h[i:j if j > 0 else len(h)]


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
            g.keys('Y')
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
            g.keys('Y')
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
    # Floor 1 hides one skill potion per district on boss ground or in a side
    # area (never the arrival map): wizard level travel to a boss map. A
    # component check of placement and effect, not campaign evidence.
    maps, links, here = world_graph(g)
    bm = next(m for m, v in sorted(maps.items()) if v['floor'] == 1 and v['flags'] & WMAP_BOSS)
    g.keys('&~', 0.6); g.keys('D', 0.6); g.keys('%d\r' % (bm + 1), 1.0)
    for _ in range(120):
        if not re.search(r'Generating dungeon|building the', g.text()):
            break
        g.settle(0.5)
    answer_prompts(g)
    g.lua('pt_clear()')
    r = lua_out(g, 'pt_goto_item("potion of %u")', r'PT: on item .*potion of ([A-Z][\w ]+)')
    check('a skill potion lies on Floor 1 boss ground (map %d)' % bm, r is not None)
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


def scen_killpractice():
    """A killing blow trains like any other hit (unarmed and weapon)."""
    g = game('kprac', seed=909, occupation='f')       # martial arts instructor
    def prog(key):
        r = lua_out(g, 'pt_pskill("%s")' % key, r'PT: pskill [^\n]*? (\d+) (\d+)/\d+')
        return int(r.group(2)) if r else None
    b = prog('Unarmed Combat')
    for i in range(3):
        g.lua('pt_clear(); pt_floor_line(1, 0, 2); pt_mons(1, 0, "rat hp:1")')
        walk(g, (1, 0)); g.settle(0.4)
    a = prog('Unarmed Combat')
    kills = g.history().count('You kill the rat')
    check('one-hit unarmed kills add Unarmed Combat practice (%d kills)' % kills,
          a is not None and b is not None and a > b and kills >= 1, '%s -> %s' % (b, a))
    # Every kill on its own turn teaches: the per-turn gate must not stick.
    check('each kill on a new turn adds practice again (%d kills: %s -> %s)' % (kills, b, a),
          a is not None and b is not None and a - b >= kills >= 2, '%s -> %s' % (b, a))
    dump(g, 'killpractice')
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
    g = game('pet', species='Human', background='Fighter', seed=1001, occupation='j')
    g.lua("pt_clear()")
    # Setup: a practised handler (the checks themselves are ordinary).
    g.lua('pt_pskill("animal_handling", 15)')
    for _ in range(3):
        g.wiz_item('bonding treat'); g.pickup_all()
    treat = inv_letter(g, 'bonding treat')
    check('treat bags merge into one stack of uses (3 carried + 3 found)', inv_letter(g, 'bonding treats %(6%)') is not None)
    check('treats in pack', bool(treat))
    g.lua('pt_floor_line(1, 0, 4); local m = pt_mons(1, 0, "jackal"); m.set_hp(1)')
    m = g.mark()
    for _ in range(4):
        g.keys('V' + (treat or 'a'))
        g.settle()
        if g.seen(r'decides you.re its|ACHIEVEMENT: Not Alone', m):
            break
        if g.seen(r'nothing has changed', m):
            # A refused attempt can't be repeated unchanged: a fresh animal.
            g.lua('local o = pt_find_like("jackal") if o then o.dismiss() end')
            g.lua('local m = pt_mons(1, 0, "jackal"); m.set_hp(1)')
    hist = recent(g)
    check('hostile jackal calmed first', re.search(r'stops fighting|takes the treat warily', hist) is not None, hist[-800:])
    check('jackal bonded', 'ACHIEVEMENT: Not Alone' in hist)
    m = g.mark()
    g.keys('V' + (treat or 'a')); g.settle()
    check('feeding the companion heals it', g.seen('wolfs down the treat', m), g.text())
    lvl = lua_out(g, 'pt_pet_prop("dce_pet_level")', r'PT: prop (\S+)')
    check('companion starts at level 1', lvl and lvl.group(1) == '1')
    # Companion fights: weak hostile predators near it (rats are peaceful scavengers now).
    xl0 = lua_out(g, 'crawl.mpr("PT: xp " .. you.xl)', r'PT: xp (\d+)')
    for i in range(12):
        g.lua('pt_clear_foes(); pt_goto_pet(); pt_mons_by_pet("ball python hp:2")')
        for _ in range(8):
            g.keys('s')
        lv = lua_out(g, 'pt_pet_prop("dce_pet_level")', r'PT: prop (\S+)')
        if lv and lv.group(1) not in ('1', 'none', 'nopet'):
            break
    lvl2 = lua_out(g, 'pt_pet_prop("dce_pet_level")', r'PT: prop (\S+)')
    check('companion advances by fighting', lvl2 and lvl2.group(1) not in ('1', 'none'), lvl2.group(0) if lvl2 else '')
    # Carrier.
    g.wiz_item('companion carrier'); g.pickup_all()
    car = inv_letter(g, 'companion carrier')
    g.lua('pt_clear_foes(); pt_goto_pet()')
    m = g.mark()
    g.keys('V' + (car or 'a'))
    check('companion goes into the carrier', g.seen('into the carrier', m), g.text())
    m = g.mark()
    g.keys('V' + (car or 'a')); g.settle(1.0)
    hist = recent(g)
    check('companion released from the carrier', 'bounds out' in hist, g.text())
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
    """Survivor magic (Spec 01): spells are known, not memorised. A tome
    teaches its spell if the crawler meets its base mana, Intelligence and
    school ranks (Spec 05 catalogue);
    a spell scroll gives one cast and teaches nothing; a ring lends its spell
    only while worn, with a recharge that keeps running when it comes off;
    casting at a real foe trains that spell's own rank, and rank 5 cuts its
    mana cost and adds range."""
    g = game('magic', seed=1201, occupation='i')     # schoolteacher: INT 13
    g.lua('pt_clear()')
    mp = lua_out(g, 'pt_mp()', r'PT: mp (\d+) (\d+)')
    check('maximum mana equals Intelligence (13)', mp and mp.group(2) == '13', mp and mp.group(0))
    check('a survivor starts with no spells', spells(g) == [], repr(spells(g)))
    # Mephitic Cloud builds on three schools (Spec 05): refused without them,
    # and the tome stays.
    g.lua('pt_give("tome", "Mephitic Cloud")')
    mk = g.mark(); g.keys(','); g.settle(1.0); answer_prompts(g)
    check('tome refused without the school ranks it builds on', g.seen(r'builds\s+on', mk) and spells(g) == [],
          recent(g)[-400:])
    check('refused tome is not spent', g.seen(r'set the tome down', mk))
    g.lua('pt_floor_line(1, 0, 2)'); g.keys('l'); g.settle()   # dry floor: not into the arrival's water
    g.lua('pt_give("tome", "Magic Dart")')
    mk = g.mark(); g.keys(','); g.settle(1.0); answer_prompts(g)
    check('level-1 tome learned for good', re.search(r'learned\s+Magic\s+Dart', recent(g)) and spells(g) == ['Magic Dart'],
          '%r %s' % (spells(g), recent(g)[-300:]))
    g.lua('pt_floor_line(1, 0, 2)'); g.keys('l'); g.settle()   # dry floor: not into the arrival's water
    g.lua('pt_give("tome", "Sandblast")')
    g.keys(','); g.settle(1.0); answer_prompts(g)
    # Casting at a real foe trains the spell itself.
    g.lua('pt_clear_near(8); pt_floor_line(1, 0, 6); pt_mons(6, 0, "ogre")')
    for _ in range(3):
        g.keys('z'); g.keys('a'); g.settle()
        if re.search(r'Aiming|target|Press|Casting', g.text()):
            g.keys('.')
        g.settle(); answer_prompts(g)
    pr = lua_out(g, 'pt_pskill("spell:Magic Dart")', r'PT: pskill spell:Magic Dart (\d+) (\S+)')
    check('casting at a foe trains the spell\'s own rank', pr and pr.group(2).split('/')[0] not in ('0', ''),
          pr and pr.group(0))
    g.lua('pt_clear_near(8); pt_pskill("Spellcasting", 10); pt_pskill("Earth Magic", 10)')
    info0 = lua_out(g, 'pt_spellinfo("Sandblast")', r'PT: spellinfo (\d+) (-?\d+) (\d+)')
    g.lua('pt_pskill("spell:Sandblast", 5)')
    info5 = lua_out(g, 'pt_spellinfo("Sandblast")', r'PT: spellinfo (\d+) (-?\d+) (\d+)')
    check('rank 5 mastery: more range and power', info0 and info5
          and int(info5.group(2)) > int(info0.group(2)) and int(info5.group(3)) > int(info0.group(3)),
          '%s -> %s' % (info0 and info0.group(0), info5 and info5.group(0)))
    # Spell scroll: one cast, teaches nothing.
    g.lua('pt_clear_near(8); pt_floor_line(1, 0, 4); pt_mons(4, 0, "ogre"); pt_give("scroll", "Shock")')
    g.keys(','); g.settle(1.0); answer_prompts(g)
    sc = inv_letter(g, 'scrolls? of %u')
    g.keys('r'); g.settle(); g.keys(sc or 'a'); g.settle(1.0)
    if re.search(r'Aiming|target|Press|Direction|Casting', g.text()):
        g.keys('.'); g.settle()
    answer_prompts(g); g.esc()
    check('spell scroll used up and teaches nothing',
          inv_letter(g, 'scrolls? of %u') is None and 'Shock' not in (spells(g) or []), repr(spells(g)))
    # Ring: lends Foxfire while worn; recharge survives taking it off.
    g.lua('pt_clear(); pt_give("ring", "Foxfire")')
    g.keys(','); g.settle(1.0); answer_prompts(g)
    ring = inv_letter(g, 'ring')
    wear(g, ring)
    check('worn ring lends its spell', 'Foxfire' in (spells(g) or []), repr(spells(g)))
    g.lua('pt_clear_near(8); pt_floor_line(1, 0, 6); pt_mons(6, 0, "ogre")')
    letter = 'c'
    g.keys('z'); g.keys(letter); g.settle()
    if re.search(r'Aiming|target|Press|Casting', g.text()):
        g.keys('.')
    g.settle(); answer_prompts(g)
    g.lua('pt_clear_near(8)')
    mk = g.mark()
    g.keys('z'); g.keys(letter); g.settle(); answer_prompts(g); g.esc()
    check('lent spell recharges between casts', g.seen(r'still recharging', mk), recent(g)[-300:])
    remove(g, ring)
    check('removing the ring takes the lent spell away', 'Foxfire' not in (spells(g) or []), repr(spells(g)))
    wear(g, ring)
    mk = g.mark()
    g.keys('z'); g.keys(letter); g.settle(); answer_prompts(g); g.esc()
    check('re-wearing does not reset the recharge', g.seen(r'still recharging', mk), recent(g)[-300:])
    remove(g, ring)
    g.save_and_quit(); g.start()
    check('learned spells survive reload, lent one does not', (spells(g) or []) == ['Magic Dart', 'Sandblast'], repr(spells(g)))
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


CATALOGUE = {'Magic Dart', 'Freeze', 'Foxfire', 'Sting', 'Shock', 'Sandblast', 'Slow',
             'Apportation', 'Soul Splinter', 'Blink', 'Call Imp', 'Grave Claw',
             'Mephitic Cloud', 'Inner Flame', 'Passwall', 'Swiftness',
             'Confusing Touch', 'Dig', 'Fireball'}


def scen_knowledge():
    """Spell knowledge on a crawler's floor: only DCE's catalogue spells are
    generated (native books and parchments become catalogue tomes, and a
    native spellbook can't teach anything outside it); a tome asks for its
    base mana, Intelligence and permanent school ranks, with no circular
    prerequisite (each school rank can be raised by a learnable spell of that
    school, or the merchant's potion); a book shop is the knowledge merchant
    (two distinct tomes at 20, a scroll of each at 5, a skill potion at 18)."""
    g = game('know', seed=1301, occupation='a')     # warehouse worker: INT 7
    g.lua('pt_clear()')
    # Native books made on this floor.
    g.lua('dgn.dce_give("nativebooks", "")')
    g.settle(0.3)
    g.lua('local x, y = you.pos() for _, it in ipairs(dgn.items_at(x, y) or {}) do '
          'crawl.mpr("PT: fi " .. it.name()) end crawl.mpr("PT: fi end")')
    g.settle(0.5)
    names = [n.strip() for n in re.findall(r'PT: fi ([^;\n]+)', g.text())]
    names = [n for n in names if n != 'end' and '"' not in n]
    bad = [n for n in names if not (n.startswith('tome of ') and n[len('tome of '):] in CATALOGUE)]
    check('native books generated on the floor are catalogue tomes (%d)' % len(names),
          names and not bad, repr(names))
    g.lua('pt_clear(); pt_floor_line(1, 0, 2)'); g.keys('l'); g.settle()
    # Blink builds on Translocations 1: refused, then learned once the rank is held.
    g.lua('pt_give("tome", "Blink")')
    mk = g.mark(); g.keys(','); g.settle(1.0); answer_prompts(g)
    check('Blink refused without Translocations 1', g.seen(r'builds\s+on\s+Translocations', mk)
          and 'Blink' not in (spells(g) or []), recent(g)[-300:])
    check('the refused tome is not spent', g.seen(r'set the tome down', mk))
    g.lua('pt_pskill("Translocations", 1)')
    mk = g.mark(); g.keys(','); g.settle(1.0); answer_prompts(g)
    check('Blink learned once Translocations 1 is the crawler\'s own', 'Blink' in (spells(g) or []),
          '%r %s' % (spells(g), recent(g)[-300:]))
    # A basic tome: an ordinary human (INT 7, no magic) learns it.
    g.lua('pt_floor_line(1, 0, 2)'); g.keys('l'); g.settle()
    g.lua('pt_give("tome", "Magic Dart")')
    g.keys(','); g.settle(1.0); answer_prompts(g)
    check('an ordinary human learns a basic tome', 'Magic Dart' in (spells(g) or []), repr(spells(g)))
    # The knowledge merchant.
    g.lua('pt_clear(); pt_floor_line(1, 0, 2)')
    g.lua('dgn.dce_give("bookshop", "")'); g.settle(0.3)
    x, y = player_pos(g)
    g.lua('pt_moveto(%d, %d)' % (x + 1, y)); g.settle(0.3)
    g.lua('local inv = items.shop_inventory() if inv then for _, e in ipairs(inv) do '
          'crawl.mpr("PT: st " .. e[2] .. " " .. e[1].name()) end end crawl.mpr("PT: st end")')
    g.settle(0.5)
    stock = [(int(p), n.strip()) for p, n in re.findall(r'PT: st (\d+) ([^;\n]+)', g.text())]
    tomes = [(p, n) for p, n in stock if n.startswith('tome of ')]
    scrolls = [(p, n) for p, n in stock if 'scroll' in n]
    pots = [(p, n) for p, n in stock if 'potion' in n]
    print('  knowledge stock: %r' % stock)
    # Prices are the posted ones after Charisma (CHA 8: +4%).
    check('two distinct catalogue tomes', len(tomes) == 2 and tomes[0][1] != tomes[1][1]
          and all(n[len('tome of '):] in CATALOGUE for _, n in tomes), repr(stock))
    check('two spell scrolls and one skill potion', len(scrolls) == 2 and len(pots) == 1, repr(stock))
    check('posted prices 20 / 5 / 18 (Charisma adjusted)', all(19 <= p <= 22 for p, _ in tomes)
          and all(4 <= p <= 6 for p, _ in scrolls) and all(17 <= p <= 20 for p, _ in pots), repr(stock))
    g.p.close()


def scen_earlyknow():
    """Spec 12/05 early knowledge: across the first two maps a crawler walks
    into, one basic tome or one ordinary recipe lies on the way in (half the
    time each over seeds); the second map adds a basic spell scroll, and the
    third a basic tome if the early find was a recipe. Real passages."""
    kinds, sight = [], []
    for seed in [int(x) for x in os.environ.get('PT_SEEDS', '1,2,3,4,5,6,7,8').split(',')]:
        g = game('early%d' % seed, seed=seed, occupation='a')
        drops = []
        maps, links, here = world_graph(g)
        states = [lua_out(g, 'crawl.mpr("PT: early " .. dgn.dce_early())', r'PT: early (\S+) (\d) (\d) (-?\d+) (\d+)')]
        cur, visited = 0, {0}
        for step in range(2):
            nxt = None
            for key, pos in sorted(links_here(g).items()):
                if key[0] != 'L':
                    continue
                a, b, k = links[int(key[1:])]
                other = b if a == cur else a
                if other not in visited and maps[other]['floor'] == 1:
                    nxt = (key, pos, other)
                    break
            if not nxt:
                break
            key, pos, other = nxt
            g.lua('pt_moveto(%d, %d)' % pos)
            g.keys('>'); g.settle(0.6)
            for _ in range(120):
                if not re.search(r'Generating dungeon|building the', g.text()):
                    break
                g.settle(0.5)
            answer_prompts(g)
            cur = other; visited.add(cur)
            states.append(lua_out(g, 'crawl.mpr("PT: early " .. dgn.dce_early())', r'PT: early (\S+) (\d) (\d) (-?\d+) (\d+)'))
            dr = lua_out(g, 'crawl.mpr("PT: drop " .. dgn.dce_early_drop())', r'PT: drop (.*)')
            drops.append(dr.group(1).strip() if dr else '?')
        st = [x.groups() if x else None for x in states]
        print('  seed %d: %s drops (what:steps:in-sight) %s' % (seed, st, drops))
        for d in drops:
            for one in d.split():
                if one.count(':') == 2:
                    sight.append(one.split(':')[2] == '1')
        # judged by the maps actually reached (kind, scroll, tome, map, visited)
        ok = all(st[:2]) and len(st) >= 2 and st[1][4] == '2' and st[1][3] != st[0][3] \
            and st[1][0] in ('tome', 'recipe') and st[1][1] == '1' \
            and (len(st) < 3 or not st[2] or st[2][4] != '3' or st[2][2] == '1')
        check('seed %d: tome or recipe by the second map, scroll on it, a tome by the third' % seed, ok, str(st))
        if st[1]:
            kinds.append(st[1][0])
        g.save_and_quit()
    check('early finds are in sight from where the crawler arrives (%d/%d)'
          % (sum(sight), len(sight)), sight and all(sight), str(sight))
    check('both tomes and recipes turn up as the early find (%s)' % kinds,
          'tome' in kinds and 'recipe' in kinds, str(kinds))


def scen_arrival():
    """Entrance requirements on the arrival map, measured by real walking
    paths from the shaft at game start, over many seeds and occupations."""
    seeds = [int(x) for x in os.environ.get('PT_ARRIVAL_SEEDS', ','.join(str(i) for i in range(1, 25))).split(',')]
    occs = 'abcdefghijklmn'
    bad, awake, hostile = [], 0, 0
    for i, seed in enumerate(seeds):
        g = game('arr%d' % seed, seed=seed, occupation=occs[i % len(occs)])
        r = _block(g, 'crawl.mpr("PT: A " .. dgn.dce_arrival_report())', 'A')
        g.save_and_quit()
        rep = dict(kv.split('=') for kv in r[-1].split()) if r and r[-1] else {}
        print('  seed %d occ %s: %s' % (seed, occs[i % len(occs)], r[-1] if r else 'no report'))
        if not rep:
            bad.append((seed, 'no report')); continue
        v = {k: int(x) for k, x in rep.items()}
        hostile += v['h']; awake += v['a']
        why = []
        if v['e']: why.append('elite or boss within 30 actions')
        if v['s']: why.append('signature threat within 30 actions')
        if v['vb']: why.append('opening group too large or strong')
        if v['w'] < 0: why.append('no weapon within 30 safe steps')
        if not v['x']: why.append('no way round the opening group')
        if not v.get('u', 1): why.append('every way out is in sight of an elite or signature threat')
        if v.get('m', 0): why.append('a mobile venomous/explosive/electrical hunter on the arrival map')
        if not v.get('o', 0): why.append('no way out kept clear of territory')
        if v.get('t', 0): why.append('a toll post guards a passage beside the shaft')
        if not 0 <= v.get('med', -1) <= 30: why.append('no medical supplies within 30 safe steps (%d)' % v.get('med', -1))
        if not 0 <= v.get('sr', -1) <= 100: why.append('no safe room within 100 steps (%d)' % v.get('sr', -1))
        if why:
            bad.append((seed, ', '.join(why)))
    check('arrival requirements hold on %d seeds' % len(seeds), not bad, str(bad))
    print('  hostiles on the arrival maps: %d, awake at the start: %d (native sleep state kept)' % (hostile, awake))


def scen_exitway():
    """The System marks the nearest exit and the unclaimed way to it when the
    crawler lands: ordinary travel (level map, '>', '.') then reaches a
    passage without the crawler having seen the way."""
    for seed in [int(x) for x in os.environ.get('PT_SEEDS', '1,2,5').split(',')]:
        g = game('exitway%d' % seed, seed=seed, occupation='a')
        mk = g.mark()
        g.keys('s', 0.8)
        check('seed %d: the System marks the exit and the way there' % seed,
              re.search(r'Nearest exit marked on your map: [^.]*, and the way there',
                        ' '.join(recent(g).split())) is not None, recent(g)[-300:])
        start = player_pos(g)
        ends = [p for k, p in links_here(g).items() if k != 'S']
        pos = start
        # Travel stops when a creature comes into view; a player sets off again.
        for _ in range(6):
            g.keys('X', 0.8); g.keys('>', 0.5); g.keys('.', 0.5)
            for _ in range(40):
                g.settle(0.3)
                if re.search(r'There is an? .*(leading|stairwell)', g.text()[-600:]):
                    break
            g.keys('\x1b', 0.3)
            pos = player_pos(g)
            if pos in ends:
                break
        check('seed %d: travel follows the marked way to a passage' % seed,
              pos in ends and pos != start, 'pos %s start %s ends %s; %s' % (pos, start, ends, recent(g)[-300:]))
        g.p.close()


def scen_bossthreat():
    """A district boss is never shown to the crawler as a trivial or easy
    creature, whatever body it was built on."""
    for seed in [int(x) for x in os.environ.get('PT_SEEDS', '1,2,5').split(',')]:
        g = game('bthreat%d' % seed, seed=seed, occupation='a')
        maps, links, here = world_graph(g)
        bosses = sorted(m for m, v in maps.items() if v['floor'] == 1 and v['flags'] & 1)
        for m in bosses[:3]:
            g.lua('debug.goto_place("D:%d"); debug.generate_level()' % (m + 1))
            g.settle(0.3)
            b = lua_out(g, 'pt_boss(false)', r'PT: (no boss|boss .*)')
            t = lua_out(g, 'pt_boss_threat()', r'PT: bossthreat (\S+)')
            name = b.group(1) if b else '?'
            check('seed %d map %d: %s shown at least tough' % (seed, m, name),
                  t is not None and t.group(1).isdigit() and int(t.group(1)) >= 2,
                  t.group(0) if t else 'none')
        g.p.close()


def scen_gendepth():
    """Vault scripts see a world map's place in the world (floor and distance
    from the landing points), not the storage slot it occupies: Floor 1 maps
    stored deep still read as depth 1-4."""
    for seed in [int(x) for x in os.environ.get('PT_SEEDS', '5').split(',')]:
        g = game('gdepth%d' % seed, seed=seed, occupation='a')
        maps, links, here = world_graph(g)
        deep = sorted(m for m, v in maps.items() if v['floor'] == 1 and m >= 8)[:3]
        for m in deep:
            g.lua('debug.goto_place("D:%d"); debug.generate_level()' % (m + 1)); g.settle(0.3)
            r = lua_out(g, 'crawl.mpr("PT: depthis " .. you.depth())', r'PT: depthis (\d+)')
            check('seed %d map %d (stored D:%d, tier %d): vaults see depth %d' % (seed, m, m + 1, maps[m]['tier'], maps[m]['tier'] + 1),
                  r is not None and int(r.group(1)) == maps[m]['tier'] + 1, r.group(0) if r else 'none')
        g.p.close()


def scen_spawndepth():
    """Wandering and replenishing creatures on Floor 1 come from Floor 1's
    depth (district fare, or a native wanderer of that depth now and then),
    however deep the map is stored: native wanderers may run a few levels
    deep, as in DCSS, but none of 9+ hit dice (the D:15+ fare) over many draws on
    its ordinary maps (optional side areas and boss ground keep their own)."""
    for seed in [int(x) for x in os.environ.get('PT_SEEDS', '5').split(',')]:
        g = game('sdepth%d' % seed, seed=seed, occupation='a')
        maps, links, here = world_graph(g)
        deep = sorted((m for m, v in maps.items() if v['floor'] == 1 and m >= 8 and not v['flags'] & 3), reverse=True)[:3]
        for m in deep:
            g.lua('debug.goto_place("D:%d"); debug.generate_level()' % (m + 1)); g.settle(0.3)
            # In batches: each placement prints debug lines, and a long batch
            # outruns the console's wait.
            best, over, who, total = 0, 0, '', 0
            for b in range(30):
                g.lua('crawl.mpr("PT: spawns%d " .. debug.wander_census(50))' % b); g.settle(1.0)
                t = re.findall(r'PT: spawns%d maxhd' % b + r' (\d+) (.*?) over9 (\d+) total (\d+)', g.text())
                if not t:
                    continue
                hd, nm, ov, tot = t[-1]
                over += int(ov); total += int(tot)
                if int(hd) > best:
                    best, who = int(hd), nm
            r = re.match(r'(\d+) (.*) (\d+)$', '%d %s %d' % (best, who, over)) if total else None
            check('seed %d map %d (stored D:%d): %d wandering spawns, none of 9+ hit dice' % (seed, m, m + 1, total),
                  r is not None and int(r.group(3)) == 0, r.group(0) if r else 'none')
        g.p.close()


def scen_territory():
    """A goblin clan at home warns an intruder once, then gives three turns:
    withdrawing keeps the peace, lingering turns it hostile. (Wizard level
    travel to a warrens map and a placed goblin: a component check.)"""
    g = game('terr', seed=5, occupation='a')
    maps, links, here = world_graph(g)
    wm = next((m for m, v in sorted(maps.items()) if v['floor'] == 1 and v['dist'] == 'warrens' and m != 0
               and not v['flags'] & WMAP_BOSS), None)
    check('a goblin warren map exists on Floor 1', wm is not None, str({m: v['dist'] for m, v in maps.items() if v['floor'] == 1}))
    if wm is None:
        return
    g.keys('&~', 0.6); g.keys('D', 0.6); g.keys('%d\r' % (wm + 1), 1.0)
    for _ in range(120):
        if not re.search(r'Generating dungeon|building the', g.text()):
            break
        g.settle(0.5)
    answer_prompts(g)
    # The goblin's end of the corridor is walled in (it stays in sight of
    # the crawler rather than wandering off round the map).
    g.lua('pt_clear(); pt_floor_line(1, 0, 9); pt_floor_line(-1, 0, 4); local x, y = you.pos(); '
          'for dx = 4, 11 do for dy = -1, 1, 2 do dgn.grid(x + dx, y + dy, "rock_wall") end end; '
          'dgn.grid(x + 10, y, "rock_wall"); debug.los_changed(); pt_mons(9, 0, "goblin")')
    g.keys('s'); g.settle()
    mk = g.mark()
    walk(g, (1, 0), 3)
    warned = g.seen(r"ground\. Turn back", mk)
    check('stepping onto its ground draws one warning', warned, recent(g)[-300:])
    walk(g, (-1, 0), 4)
    for _ in range(4):
        g.keys('s'); g.settle(0.2)
    check('withdrawing within three turns keeps the peace', not g.seen(r'had enough of you', mk), recent(g)[-300:])
    walk(g, (1, 0), 4)
    for _ in range(6):
        g.keys('s'); g.settle(0.2)
    check('lingering on its ground turns the clan hostile', g.seen(r'had enough of you|turns hostile', mk), recent(g)[-300:])
    # A parley on its ground: the old warning does not cut the talk short.
    g.lua('pt_pskill("conversation", 15)')
    mk = g.mark()
    talk(g, 'Call for a parley')
    agreed = g.seen(r'lowers its weapon', mk)
    mk2 = g.mark()
    g.keys('s'); g.settle(0.3)
    check('a parley on its ground is not cut short by the old warning',
          agreed and not g.seen(r'had enough of you', mk2), recent(g)[-400:])
    # A defensive animal: a crawler who stays beside it is warned, then bitten.
    # (in a pocket of its own, so it cannot simply wander off)
    g.lua('pt_clear(); pt_clear_near(8); local x, y = you.pos(); '
          'for dx = 1, 2 do for dy = -1, 1 do dgn.grid(x + dx, y + dy, "rock_wall") end end; '
          'debug.los_changed(); pt_mons(1, 0, "quokka att:good_neutral")')
    mk = g.mark()
    for _ in range(4):
        g.keys('s'); g.settle(0.3)
    check('standing beside a defensive animal draws a warning, then hostility',
          g.seen(r'bristles\. Too close', mk) and g.seen(r'quokka turns hostile|quokka bites you|quokka (closely |barely )?misses you', mk), recent(g)[-300:])
    # Creature knowledge: once an adder has poisoned the crawler, adders are
    # known as venomous (every adder's inspection card says so afterwards).
    g.lua('pt_clear(); pt_clear_near(8); pt_mons(1, 0, "adder")')
    mk = g.mark()
    for _ in range(30):
        g.keys('s'); g.settle(0.2)
        if g.seen(r'Noted for later: adders \(venomous attacks\)', mk) or g.seen(r'You die', mk):
            break
    check('a creature kind seen poisoning is remembered as venomous',
          g.seen(r'Noted for later: adders \(venomous attacks\)', mk), recent(g)[-300:])
    dump(g, 'territory')
    g.p.close()


def scen_world():
    """Floor 1 world graph: connected, at least two independent loops,
    settlement and scrapyard, optional side locations, two sealed
    stairwells; every passage leads to its partner entrance and back."""
    for seed in [int(x) for x in os.environ.get('PT_SEEDS', '5,17,29').split(',')]:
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
        # Arrival exits: a boss map next to the arrival map only where its
        # district has no other ordinary map away from the arrival map.
        def boss_forced(m):
            d = maps[m]['dist']
            return not any(o != 0 and maps[o]['dist'] == d and not maps[o]['flags'] & WMAP_OPTIONAL
                           and o not in adj[0] for o in f1)
        near = [m for m in adj[0] if maps[m]['flags'] & WMAP_BOSS]
        d0 = maps[0]['dist']
        rough_next = sorted({maps[b]['dist'] for a, b, k in l1 for a, b in ((a, b), (b, a))
                             if maps[a]['dist'] == d0 and maps[b]['dist'] in ('settlement', 'scrapyard')})
        check('seed %d: settlement and scrapyard are not next to the arrival district' % seed, not rough_next, str(rough_next))
        check('seed %d: the arrival map has a passage to another district' % seed,
              any(maps[m]['dist'] != maps[0]['dist'] for m in adj[0]), str(sorted(adj[0])))
        check('seed %d: arrival exits avoid boss ground where the district allows' % seed,
              all(boss_forced(m) for m in near) and len(near) < len(adj[0]), '%s of %s' % (near, sorted(adj[0])))
        if os.environ.get('PT_GRAPH_ONLY'):
            g.save_and_quit(); continue
        # Walk every passage: depth-first, returning through the same one.
        errors, bad_return, visited, sealed, strays, deep = [], [], {0}, [], [], []
        g.lua('pt_clear()')
        start = links_here(g)
        check('seed %d: arrival shaft on the first map, crawler on it' % seed,
              'S' in start and player_pos(g) == start['S'], '%s %s' % (start.get('S'), player_pos(g)))

        def take(key, pos):
            g.lua('pt_moveto(%d, %d)' % pos)
            g.keys('>'); g.settle(0.6)
            # A new map can take a while to generate.
            for _ in range(120):
                if not re.search(r'Generating dungeon|building the', g.text()):
                    break
                g.settle(0.5)
            answer_prompts(g)
            g.lua('pt_clear()')

        def stray_stairs():
            # Every stair or hatch on a world map is one of its own entrances.
            r = _block(g, 'local n = 0 for x = 1, 78 do for y = 1, 68 do '
                          'local f = dgn.feature_name(dgn.grid(x, y)) '
                          'if f:find("stone_stairs") or f:find("escape_hatch") then '
                          'crawl.mpr("PT: T " .. x .. " " .. y) end end end crawl.mpr("PT: T end")', 'T')
            stairs = {tuple(int(v) for v in l.split()) for l in r if re.fullmatch(r'\d+ \d+', l)}
            own = {p for k, p in links_here(g).items() if k[0] in 'LD'}
            return sorted(stairs - own)

        def visit(m, depth=0):
            here_links = links_here(g)
            # Deep-dungeon water life has no place on Floor 1 (native depth
            # must not leak into what a world map holds).
            for nm in _block(g, 'pt_mons_list()', 'm'):
                if re.search(r'marrowcuda|water elemental', nm):
                    deep.append('map %d: %s' % (m, nm))
            extra = stray_stairs()
            if extra:
                strays.append('map %d: %s' % (m, extra))
            # Stairwells down end Floor 1 for good: scen_descent takes one.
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
        # Save and reload: the same map and spot, and passages still lead to
        # their partner entrances (there and back, a revisit both ways).
        here0, pos0 = map_here(g), player_pos(g)
        g.save_and_quit(); g.start()
        r_map, r_pos = map_here(g), player_pos(g)
        reload_ok = r_map == here0 and r_pos == pos0
        why = 'reload put the crawler at map %s %s, saved at map %s %s' % (r_map, r_pos, here0, pos0)
        lk = sorted(k for k in links_here(g) if k[0] == 'L')
        if reload_ok and lk:
            key = lk[0]
            a, b, k = links[int(key[1:])]
            other = b if a == here0 else a
            start_pos = links_here(g)[key]
            take(key, start_pos)
            m1, p1, want1 = map_here(g), player_pos(g), links_here(g).get(key)
            reload_ok = m1 == other and p1 == want1
            why = '%s out: map %s %s, wanted map %s %s' % (key, m1, p1, other, want1)
            if reload_ok:
                take(key, links_here(g)[key])
                m2, p2 = map_here(g), player_pos(g)
                reload_ok = m2 == here0 and p2 == start_pos
                why = '%s back: map %s %s, wanted map %s %s' % (key, m2, p2, here0, start_pos)
        check('seed %d: after save and reload, map, spot and passage arrivals hold' % seed, reload_ok, why)
        hist = g.history()
        errors += re.findall(r'(Fatal lua error[^\n]*|Builder VETO[^\n]*|ERROR in[^\n]*)', hist)
        check('seed %d: no deep-dungeon water life on Floor 1' % seed, not deep, ' | '.join(deep)[:400])
        check('seed %d: every Floor 1 map reached through passages (%d/%d)' % (seed, len(visited), len(f1)),
              visited == f1 and not errors, ' | '.join(errors)[:600])
        check('seed %d: every passage returns to its own entrance' % seed, not bad_return, ' | '.join(bad_return)[:600])
        check('seed %d: no stray native stairs on any map' % seed, not strays, ' | '.join(strays)[:600])
        dump(g, 'world%d' % seed)
        g.p.close()


def scen_descent():
    """A Floor 1 stairwell leads to Floor 2's arrival point; Floor 1 closes
    behind the crawler; Floor 2's own stairwells stay sealed. (Wizard travel
    to the stairwell's map: a component check, not campaign evidence.)"""
    g = game('descent', seed=17)
    maps, links, here = world_graph(g)
    down = [(i, a, b) for i, (a, b, k) in enumerate(links) if k == LINK_DESCENT and maps[a]['floor'] == 1]
    i, a, b = down[0]
    # debug.goto_place only relabels the position; wizard level travel loads
    # the level itself.
    g.keys('&~', 0.6); g.keys('D', 0.6); g.keys('%d\r' % (a + 1), 1.0)
    for _ in range(120):
        if not re.search(r'Generating dungeon|building the', g.text()):
            break
        g.settle(0.5)
    g.lua('pt_clear()')
    pos = links_here(g).get('D%d' % i)
    check('the Floor 1 map holds its stairwell down', map_here(g) == a and pos is not None, '%s %s' % (map_here(g), pos))
    mk = g.mark()
    g.lua('pt_moveto(%d, %d)' % pos)
    g.keys('>'); g.settle(0.6)
    for _ in range(120):
        if not re.search(r'Generating dungeon|building the', g.text()):
            break
        g.settle(0.5)
    answer_prompts(g)
    now = map_here(g)
    arrive = links_here(g).get('A%d' % i)
    check('the stairwell leads to Floor 2, at its own arrival point',
          now == b and maps[b]['floor'] == 2 and player_pos(g) == arrive, '%s %s %s' % (now, player_pos(g), arrive))
    check('Floor 1 closes behind the crawler', 'closed to crawlers for good' in recent(g), recent(g)[-400:])
    down2 = [(j, x) for j, (x, y, k) in enumerate(links) if k == LINK_DESCENT and x == b]
    if down2:
        j, x = down2[0]
        p2 = links_here(g).get('D%d' % j)
        mk = g.mark()
        g.lua('pt_clear(); pt_moveto(%d, %d)' % p2)
        g.keys('>'); g.settle(0.6)
        check("Floor 2's stairwells stay sealed", map_here(g) == b and g.seen(r'sealed', mk), recent(g)[-300:])
    spot = player_pos(g)
    g.save_and_quit(); g.start()
    check('after reload the crawler is still on Floor 2 at the same spot',
          map_here(g) == b and player_pos(g) == spot, '%s %s %s' % (map_here(g), player_pos(g), spot))
    dump(g, 'descent')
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



def use_ability(g, name):
    """The ordinary ability menu: 'a', then the letter shown for name."""
    t = g.keys('a', 0.8)
    m = re.search(r'(?:^|\s)([a-zA-Z]) - ' + re.escape(name), t)
    if not m:
        g.esc(2)
        return None
    return g.keys(m.group(1), 0.8)


def choose(g, t, label):
    """Pick a menu entry by its text."""
    m = re.search(r'(?:^|\s)([a-z]) - ' + re.escape(label), t or g.text())
    if not m:
        return None
    return g.keys(m.group(1), 0.8)


def talk(g, label):
    t = use_ability(g, 'Talk')
    if t is None:
        return None
    if 'Talk to whom' in t:
        t = g.keys('.', 0.8)
    r = choose(g, t, label)
    g.settle(0.5)
    return r


def scen_social():
    """Spec 02 with ordinary actions: free inspection-style menus, a public
    information request, a parley and surrender, witnesses turning on an
    attacker, faction standing, and no unchanged retries."""
    g = game('social', seed=2201, occupation='l')   # retail worker: CHA 14
    g.lua('pt_clear()')
    g.lua('pt_mons(1, 0, "settler att:good_neutral")')
    t0 = lua_out(g, 'crawl.mpr("PT: turn " .. you.turns())', r'PT: turn (\d+)')
    t = use_ability(g, 'Talk')
    shown = t is not None and 'Ask what they know' in (t or '')
    check('talking to a settler opens the conversation menu', shown, (t or g.text())[-600:])
    g.esc(2)
    t1 = lua_out(g, 'crawl.mpr("PT: turn " .. you.turns())', r'PT: turn (\d+)')
    check('opening and cancelling a conversation takes no time',
          t0 and t1 and t0.group(1) == t1.group(1))
    m = g.mark()
    talk(g, 'Ask what they know')
    hist = recent(g)
    if "won't say" in hist[-300:]:
        # A refusal is a real outcome (about 14% here) and is not retried
        # with the same person; a different settler is asked instead.
        g.lua('pt_clear(); pt_mons(1, 0, "settler att:good_neutral")')
        talk(g, 'Ask what they know')
        hist = recent(g)
    check('public information: the settler answers about real places',
          re.search(r'settler says: "(There.s a|Watch out|That.s all)', hist) is not None, hist[-700:])
    m = g.mark()
    t = use_ability(g, 'Talk')
    g.esc(2)
    # Surrender: a badly hurt hostile goblin, Intimidation raised for setup.
    g.lua('pt_pskill("intimidation", 6)')
    g.lua('pt_clear(); pt_clear_near(8); local m = pt_mons(-1, 0, "goblin"); m.set_hp(1)')
    t = use_ability(g, 'Talk')
    if t and 'Talk to whom' in t:
        t = g.keys('.', 0.8)
    opts = t or ''
    check('a hostile goblin offers parley and surrender options',
          'Call for a parley' in opts and 'Demand their surrender' in opts, opts[-600:])
    check('options show skill, likelihood and cost', re.search(r'Intimidation/\w+, (very likely|likely|uncertain|unlikely|very unlikely)', opts) is not None)
    choose(g, opts, 'Demand their surrender (presence)')
    g.settle(0.6)
    hist = recent(g)
    ok = 'surrenders' in hist
    refused = 'refuses to give up' in hist
    check('surrender demand resolves (surrendered or refused)', ok or refused, hist[-600:])
    if ok:
        check('surrender awards the encounter XP once and the System notices',
              re.search(r'Yield|Use Your Words', hist) is not None, hist[-800:])
    sk = lua_out(g, 'pt_pskill("intimidation")', r'PT: pskill intimidation (\d+) (.*)')
    check('social action trains Intimidation by use', sk and ('/' in sk.group(2)), sk.group(0) if sk else '')
    # Theft: taking a settlement's goods in front of a settler.
    g.esc(2)
    g.lua('pt_clear(); pt_clear_near(8); pt_floor_line(1, 0, 2); pt_mons(3, 0, "settler att:good_neutral"); '
          'local x, y = you.pos(); dgn.create_item(x + 1, y, "potion of curing"); dgn.dce_mark_goods()')
    walk(g, (1, 0))
    t = g.keys(',', 0.8)
    if 'Pick up what' in t:
        t = g.keys(',', 0.3); t = g.keys('\r', 0.8)
    asked = 'belongs to' in g.text()
    if asked:
        g.keys('y', 0.8)
    answer_prompts(g)
    hist = recent(g)
    check('taking watched goods asks first, then counts as theft',
          asked and 'Thief!' in hist and inv_letter(g, 'potion') is not None, g.text()[-500:])
    notes = lua_out(g, 'pt_social()', r'PT: S (.*theft.*|.*owe.*|.*restitution.*)')
    check('theft leaves a debt to settle', notes is not None, notes and notes.group(0))
    # Assaulting a settler: witnesses turn, standing drops.
    g.lua('pt_clear(); pt_clear_near(8); pt_mons(0, -1, "settler att:good_neutral"); pt_mons(0, -3, "settler att:good_neutral")')
    # Ctrl+direction: attack in place (walking into a peaceful creature swaps).
    t = g.keys('\x0b', 0.8)
    if re.search(r'Really attack|\(y/n\)', t):
        g.keys('Y', 0.8)
    answer_prompts(g)
    g.settle(0.5)
    hist = recent(g)
    check('attacking a peaceful settler turns its people hostile',
          re.search(r'settlers turn on you|turns hostile', hist) is not None, hist[-600:])
    dump(g, 'social')
    g.p.close()


def hp(g):
    r = lua_out(g, 'local h, m = you.hp() crawl.mpr("PT: hp " .. h .. " " .. m)', r'PT: hp (\d+) (\d+)')
    return (int(r.group(1)), int(r.group(2))) if r else (0, 0)


def pskill(g, key):
    r = lua_out(g, 'pt_pskill("%s")' % key, r'PT: pskill %s (\d+) (.*)' % key)
    return (int(r.group(1)), r.group(2).strip()) if r else (None, '')


def scen_practical():
    """Spec 01 practical play with ordinary keys: a paramedic dresses their
    own wound (Medicine practice), harvests a rat (Harvesting, meat), cooks
    it at a workbench (Cooking) and eats the ration (regeneration)."""
    g = game('practi', seed=2301, occupation='c')     # paramedic
    g.lua('pt_clear()')
    mr0, _ = pskill(g, 'medicine')
    check('paramedic starts with Medicine 3', mr0 == 3, str(mr0))
    # Get hurt by something real, then kill it.
    g.lua('pt_mons(1, 0, "goblin")')
    for _ in range(12):
        g.keys('s')
        h, m = hp(g)
        if h < m - 4:
            break
    for _ in range(25):
        if not lua_out(g, 'pt_dir_to("goblin")', r'PT: dir'):
            break
        walk(g, (1, 0))
    h0, hmax = hp(g)
    check('hurt by a goblin', h0 < hmax, '%d/%d' % (h0, hmax))
    m = g.mark()
    t = use_ability(g, 'Field Treatment')
    if t and 'Dress whose' in t or (t and 'yourself' in t):
        t = choose(g, t, 'yourself') or t
    for _ in range(4):
        g.keys('s')
    h1, _ = hp(g)
    hist = recent(g)
    check('field dressing heals 4 + Medicine', h1 > h0 and re.search(r'dress|bandage|wound', hist[-1500:]) is not None,
          '%d -> %d: %s' % (h0, h1, hist[-500:]))
    _, prog = pskill(g, 'medicine')
    check('treatment trains Medicine by use', '/' in prog and not prog.startswith('0/'), prog)
    # A rat: kill it, harvest the corpse.
    # A fresh rat is hostile until it has looked the crawler over (rats are
    # defensive, not aggressive): strike at once, the ordinary way.
    # Half of kills leave no corpse (native): try a few rats.
    for _ in range(5):
        g.lua('pt_clear_near(8); pt_floor_line(1, 0, 1); pt_mons(1, 0, "rat hp:1")')
        walk(g, (1, 0))
        for _ in range(3):
            r = lua_out(g, 'pt_at(1, 0)', r'PT: at (.*)')
            if not r or 'rat' not in r.group(1):
                break
            walk(g, (1, 0))
        mc = g.mark()
        walk(g, (1, 0))
        if g.seen(r'rat corpse', mc):
            break
        walk(g, (-1, 0))
    m = g.mark()
    g.pickup_all(); g.settle(0.5)
    hist = recent(g)
    check('harvesting a rat yields meat', re.search(r'harvest .*cut of meat', hist[-1200:]) is not None, hist[-600:])
    # Cook it at a workbench.
    g.lua('pt_place_map("dce_safe_room_den")')
    wd = dir_of(g, 'pt_goto_marker("workbench")')
    m = g.mark()
    if wd:
        walk(g, wd)
    t = g.text()
    t2 = choose(g, t, 'Cook a ration')
    g.esc(2)
    check('cooking at the workbench makes a ration', 'cooked ration' in recent(g), (t2 or t)[-600:])
    ration = inv_letter(g, 'cooked ration')
    m = g.mark()
    if ration:
        g.keys('V' + ration); g.settle(0.5)
    check('eating the ration gives its regeneration buff', g.seen(r'regenerat|warmth|feel', m), g.text()[-500:])
    dump(g, 'practical')
    g.p.close()

def scen_startgear():
    """Occupation possessions are in use from the first turn: the guard holds
    the baton and wears the vest, the clothes stay packed."""
    g = game('startgear', seed=5, occupation='g')
    w = lua_out(g, 'local i = items.equipped_at("weapon"); crawl.mpr("PT: wpn " .. (i and i.name() or "none"))', r'PT: wpn (.+)')
    a = lua_out(g, 'local i = items.equipped_at("body armour"); crawl.mpr("PT: arm " .. (i and i.name() or "none"))', r'PT: arm (.+)')
    check('guard starts wielding the baton', w is not None and 'baton' in w.group(1), w and w.group(1))
    check('guard starts wearing the protective vest', a is not None and 'vest' in a.group(1), a and a.group(1))
    c = inv_letter(g, 'clothes')
    check('everyday clothes are packed, not lost', c is not None)
    dump(g, 'startgear')
    g.save_and_quit()


def scen_walkout():
    """Dropped among a territorial clan: the shortest walk to a passage is
    left clear, so travelling straight out draws no warning and no fight."""
    for seed in [int(x) for x in os.environ.get('PT_WALKOUT_SEEDS', '1,2').split(',')]:
        g = game('walkout%d' % seed, seed=seed, occupation='k')
        maps, links, here = world_graph(g)
        dist = maps[here]['dist'] if here in maps else '?'
        on = None
        for hop in range(1, 7):
            g.keys('X'); g.keys('>' * hop); g.keys('.')
            answer_prompts(g)
            g.esc(2)
            r = _block(g, 'local x, y = you.pos(); for l in dgn.dce_links_here():gmatch("[^\\n]+") do local k, lx, ly = l:match("(%S+) (%d+) (%d+)"); if tonumber(lx) == x and tonumber(ly) == y and k ~= "S" then crawl.mpr("PT: O " .. k) end end', 'O')
            if r:
                on = r[-1]; break
        hist = g.history()
        hist = hist[hist.find('PT: W'):] if 'PT: W' in hist else hist
        warned = len(re.findall(r'Turn back\.', hist))
        hostile = re.search(r'has had enough of you', hist) is not None
        check('seed %d (%s arrival): travelling to a passage reaches one' % (seed, dist), on is not None, hist[-500:])
        check('seed %d (%s arrival): no territorial warning on the way out' % (seed, dist), warned == 0 and not hostile, hist[-800:])
        dump(g, 'walkout%d' % seed)
        g.save_and_quit()


def scen_watercensus():
    """Generate each Floor 1 world map in place (wizard) and count the water
    life it holds: native deep-dungeon fish must not appear on Floor 1."""
    deep, eels = [], 0
    for seed in [int(x) for x in os.environ.get('PT_WATER_SEEDS', '5,17,29,41').split(',')]:
        g = game('water%d' % seed, seed=seed, occupation='a')
        maps, links, here = world_graph(g)
        f1 = sorted(m for m, v in maps.items() if v['floor'] == 1)
        for m in f1:
            if m:
                g.lua('debug.goto_place("D:%d"); debug.generate_level()' % (m + 1))
                g.settle(0.3)
            names = _block(g, 'pt_mons_list()', 'm')
            eels += sum(1 for n in names if 'electric eel' in n)
            for n in names:
                if re.search(r'marrowcuda|water elemental', n):
                    deep.append('seed %d map %d: %s' % (seed, m, n))
        g.save_and_quit()
    print('   electric eels on Floor 1 maps: %d' % eels)
    check('no deep-dungeon water life on Floor 1 maps', not deep, ' | '.join(deep)[:500])


SCENARIOS = {
    'knowledge': scen_knowledge, 'earlyknow': scen_earlyknow,'watercensus': scen_watercensus, 'social': scen_social, 'practical': scen_practical, 'firearms': scen_firearms, 'boxes': scen_boxes, 'fullpack': scen_fullpack,
             'saferoom': scen_saferoom, 'skills': scen_skills, 'brawler': scen_brawler,
             'trap': scen_trap, 'descent': scen_descent, 'companion': scen_companion, 'arena': scen_arena,
             'districts': scen_districts, 'magic': scen_magic, 'scavenger': scen_scavenger, 'settlement': scen_settlement, 'rescue': scen_rescue,
             'gensweep': scen_gensweep, 'killpractice': scen_killpractice, 'world': scen_world, 'arrival': scen_arrival, 'territory': scen_territory, 'exitway': scen_exitway, 'bossthreat': scen_bossthreat, 'gendepth': scen_gendepth, 'spawndepth': scen_spawndepth, 'explorestop': scen_explorestop, 'startgear': scen_startgear, 'walkout': scen_walkout}

if __name__ == '__main__':
    names = sys.argv[2:] or list(SCENARIOS)
    for n in names:
        print('== ' + n)
        SCENARIOS[n]()
    bad = [n for n, ok in results if not ok]
    print('%d checks, %d failed' % (len(results), len(bad)))
    sys.exit(1 if bad else 0)
