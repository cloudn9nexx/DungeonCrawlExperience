# Minimal pty driver for the native console build (engineering tests only).
# From tools/content-probe (commit 58ec1e6); runs ./crawl by absolute path.
import pexpect, pyte, re, time

class Term:
    def __init__(self, cmd, cwd, rows=40, cols=120):
        self.screen = pyte.Screen(cols, rows)
        self.stream = pyte.ByteStream(self.screen)
        cmd = cmd.replace('./crawl', cwd + '/crawl', 1)
        self.p = pexpect.spawn(cmd, cwd=cwd, dimensions=(rows, cols),
                               env={'TERM': 'xterm-256color', 'HOME': '/root',
                                    'PATH': '/usr/bin:/bin'})

    def pump(self, t=0.5):
        end = time.time() + t
        while time.time() < end:
            try:
                self.stream.feed(self.p.read_nonblocking(65536, timeout=0.1))
            except pexpect.TIMEOUT:
                pass
            except pexpect.EOF:
                return False
        return True

    def text(self):
        return '\n'.join(l.rstrip() for l in self.screen.display)

    def send(self, s, t=0.6):
        self.p.send(s)
        self.pump(t)
        return self.text()

    def wait(self, pat, timeout=20):
        end = time.time() + timeout
        while time.time() < end:
            if not self.pump(0.3):
                break
            if re.search(pat, self.text()):
                return True
        return bool(re.search(pat, self.text()))
