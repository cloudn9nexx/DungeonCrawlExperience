#!/usr/bin/env python3
"""Drive the native console build through a pseudo-terminal for play tests.

Wizard mode only sets situations up (items, monsters, places); the actions
under test (firing, opening boxes, talking, saving, reloading) are ordinary
player keys. Needs: pip install pexpect pyte. Build: crawl-ref/source
`make WIZARD=y TILES=` (a separate tree from the wasm build).
"""
import os, re, shutil, time
import pexpect, pyte

ROWS, COLS = 24, 80


class Game:
    def __init__(self, crawl, workdir, name, species='Human', background='Fighter',
                 seed=None, fresh=True, extra_rc='', helpers=None, occupation='a',
                 attrs='aaa', attr_keys=''):
        self.helpers, self.occupation, self.attrs = helpers, occupation, attrs
        # Adjustments on the attribute screen (A-E take back, a-e add), in order.
        self.attr_keys = list(attr_keys)
        self.crawl, self.dir, self.name = crawl, workdir, name
        self.species, self.background, self.seed = species, background, seed
        if fresh and os.path.isdir(workdir):
            shutil.rmtree(workdir)
        os.makedirs(workdir, exist_ok=True)
        self.rc = os.path.join(workdir, 'init.txt')
        with open(self.rc, 'w') as f:
            f.write('show_more = false\nrestart_after_game = false\n'
                    'travel_delay = -1\nexplore_delay = -1\nrest_delay = -1\n'
                    'show_travel_trail = false\nclear_messages = false\n'
                    'autofight_stop = 0\nautopickup = \n'
                    'default_manual_training = true\n'
                    'dump_message_count = 1000\n' + extra_rc)
        self.log = []
        self.start()

    def start(self):
        args = ['-name', self.name, '-species', self.species, '-background',
                self.background, '-rc', self.rc, '-dir', self.dir, '-wizard']
        if self.seed is not None:
            args += ['-seed', str(self.seed)]
        self.screen = pyte.Screen(COLS, ROWS)
        self.stream = pyte.ByteStream(self.screen)
        self.p = pexpect.spawn(self.crawl, args, cwd=os.path.dirname(self.crawl),
                               dimensions=(ROWS, COLS), env=dict(os.environ, TERM='xterm'))
        t = self.wait(r'choice of|Place:|Health:|dungeon took you', 60)
        # Survivor creation: occupation, (civilian skills), attributes, review.
        for _ in range(40):
            if re.search(r'Place:|Health:', t) and 'attribute point' not in t:
                break
            if 'dungeon took you' in t:
                t = self.keys(self.occupation, 1.0)
                if 'dungeon took you' in t:      # first key can be eaten
                    t = self.keys(self.occupation, 1.0)
            elif 'What were you good at' in t:
                t = self.keys('a', 0.8)
            elif re.search(r'Place (\d+) more attribute point', t):
                n = int(re.search(r'Place (\d+) more attribute point', t).group(1))
                if self.attr_keys:
                    t = self.keys(self.attr_keys.pop(0), 0.5)
                elif n:
                    t = self.keys(self.attrs[0], 0.6)
                else:
                    t = self.keys('z', 0.8)
            elif 'y: begin' in t:
                # One keypress only: a second 'y' would walk the crawler
                # diagonally once the map is up.
                self.keys('y', 0.5)
                t = self.wait(r'Place:', 90)
                break
            elif 'choice of' in t:
                t = self.keys('+', 1.0)
            else:
                t = self.settle(0.5)
        self.wait(r'Place:', 30)
        self.settle(1.0)
        self.wizard_on()

    def wizard_on(self):
        t = self.keys('&')
        if 'Confirm with "wiz"' in t:
            self.line('wiz')
        self.esc(2)
        if self.helpers:
            # One top-level function per prompt line: long lines are slow to
            # echo and the prompt drops input typed while it redraws.
            chunks, cur = [], []
            for l in open(self.helpers).read().splitlines():
                if l.startswith('function ') and cur:
                    chunks.append(cur); cur = []
                cur.append(l.split('--')[0].strip())
            chunks.append(cur)
            for c in chunks:
                code = re.sub(r'\s+', ' ', ' '.join(c)).strip()
                if code:
                    self.lua(code)

    def settle(self, quiet=0.4, limit=20.0):
        end = time.time() + limit
        last = time.time()
        while time.time() < end:
            try:
                data = self.p.read_nonblocking(65536, timeout=0.1)
                self.stream.feed(data)
                last = time.time()
            except pexpect.TIMEOUT:
                if time.time() - last > quiet:
                    break
            except pexpect.EOF:
                break
        self.log.append(self.text())
        return self.text()

    def wait(self, pattern, limit=20.0):
        end = time.time() + limit
        while time.time() < end:
            try:
                self.stream.feed(self.p.read_nonblocking(65536, timeout=0.2))
            except pexpect.TIMEOUT:
                pass
            except pexpect.EOF:
                break
            if re.search(pattern, self.text()):
                break
        self.settle(0.3)
        return self.text()

    def text(self):
        return '\n'.join(self.screen.display)

    def keys(self, s, quiet=0.4):
        self.p.send(s)
        return self.settle(quiet)

    def line(self, s):
        return self.keys(s + '\r')

    def esc(self, n=1):
        for _ in range(n):
            self.keys('\x1b', 0.2)

    def seen(self, pattern, since=0):
        return any(re.search(pattern, t) for t in self.log[since:])

    def mark(self):
        return len(self.log)

    # --- wizard helpers (set-up only) ---
    def wiz_item(self, name):
        self.keys('&%'); self.line(name); self.esc()

    def wiz_monster(self, name):
        self.keys('&m'); self.line(name); self.esc()

    def lua(self, code):
        self.keys('&\x14'); self.line(code); self.esc(2)

    def pickup_all(self):
        t = self.keys(',')
        if 'Pick up what' in t:
            self.keys(',')      # select everything
            self.keys('\r')
        self.settle(0.5)

    def wield(self, letter):
        t = self.keys('w' + letter)
        if 'Spend multiple turns' in t or 'Really' in t:
            self.keys('Y')
        self.settle(0.5)

    def history(self):
        """The full recent message log, via a character dump (#)."""
        self.keys('#'); self.settle(0.8)
        morgue = os.path.join(self.dir, 'morgue')
        files = [os.path.join(morgue, f) for f in os.listdir(morgue)
                 if f.endswith('.txt') and f.startswith(self.name)]
        if not files:
            return ''
        return open(max(files, key=os.path.getmtime), errors='replace').read()

    def messages(self):
        self.keys('\x10')  # Ctrl-P message history
        t = self.text(); self.esc()
        return t

    def save_and_quit(self):
        self.keys('S')
        if re.search(r'Really save|\(y/n\)|Save game and exit\?', self.text()):
            self.keys('y')
        self.settle(1.0)
        self.p.expect(pexpect.EOF, timeout=20)
        self.p.close()

    def alive(self):
        return self.p.isalive()
