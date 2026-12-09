import pexpect, pyte, time, sys
class Term:
    def __init__(self, cmd, cwd, rows=40, cols=120):
        self.screen = pyte.Screen(cols, rows); self.stream = pyte.ByteStream(self.screen)
        self.p = pexpect.spawn(cmd, cwd=cwd, dimensions=(rows, cols), env={'TERM': 'xterm-256color', 'HOME': '/root', 'PATH': '/usr/bin:/bin'})
    def pump(self, t=0.5):
        end = time.time() + t
        while time.time() < end:
            try:
                data = self.p.read_nonblocking(65536, timeout=0.1)
                self.stream.feed(data)
            except pexpect.TIMEOUT: pass
            except pexpect.EOF: return False
        return True
    def text(self): return '\n'.join(l.rstrip() for l in self.screen.display)
    def send(self, s, t=0.6): self.p.send(s); self.pump(t); return self.text()
    def wait(self, pat, timeout=20):
        import re
        end = time.time() + timeout
        while time.time() < end:
            self.pump(0.3)
            if re.search(pat, self.text()): return True
        return False
