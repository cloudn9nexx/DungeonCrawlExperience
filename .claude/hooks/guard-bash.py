#!/usr/bin/env python3
"""PreToolUse guard for Bash commands (exit 2 = blocked, reason on stderr).

Enforces the repository's must-always rules:
  - never push to main (main changes only by the creative director merging a PR)
  - never skip or disable the git hooks (they run the borrowed-code check)
"""
import json
import re
import subprocess
import sys

cmd = json.load(sys.stdin).get('tool_input', {}).get('command', '')


def block(reason):
    print(f'Blocked by .claude/hooks/guard-bash.py: {reason}', file=sys.stderr)
    sys.exit(2)


for part in re.split(r'&&|\|\||;|\n|\|', cmd):
    words = part.split()
    if 'git' not in words:
        continue
    rest = words[words.index('git') + 1:]
    # skip global options such as -C <dir> or -c key=value
    while rest and rest[0].startswith('-'):
        rest = rest[2:] if rest[0] in ('-C', '-c') else rest[1:]
    if not rest:
        continue
    sub, args = rest[0], rest[1:]
    if '--no-verify' in args or (sub == 'commit' and '-n' in args):
        block('git hooks may not be skipped (--no-verify).')
    if sub == 'config' and any('hookspath' in a.lower() for a in args) and '.githooks' not in args:
        block('core.hooksPath must stay .githooks.')
    if sub == 'push':
        refs = [a for a in args if not a.startswith('-')]
        targets = [r.split(':')[-1] for r in refs[1:]]
        if any(t in ('main', 'refs/heads/main') for t in targets):
            block('pushing to main is not allowed; push a branch and open a pull request.')
        if '--all' in args or '--mirror' in args:
            block('git push --all/--mirror could update main.')
        if len(refs) <= 1:
            try:
                branch = subprocess.check_output(['git', 'branch', '--show-current'], text=True).strip()
            except Exception:
                branch = ''
            if branch == 'main':
                block('you are on main; pushing it is not allowed. Create a branch first.')
sys.exit(0)
