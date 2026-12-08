#!/usr/bin/env python3
"""Fails when borrowed code is not logged in SOURCES.md.

Rules
1. Every path or glob in SOURCES.md's "Paths here" column must match at
   least one file in the repository (no stale entries).
2. Every file in the repository that is byte-identical to a file in a donor
   repository (one listed in SOURCES.md as "Repo: <url> @ <commit>") must be
   covered by a "Paths here" entry. Files identical to the upstream game at
   the fork point are covered by the fork itself.
3. With --staged, rule 2 runs over the files being committed (pre-commit).

Donor repositories are read from ~/donors/<name> or /home/user/donors/<name>
when present; with --fetch (CI) missing ones are shallow-fetched at the
logged commit into a temporary directory.

Partial copies (a function or a few lines) cannot be detected this way; the
reviewer (AGENTS.md) checks those.
"""
import fnmatch
import os
import re
import subprocess
import sys
import tempfile

ROOT = subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], text=True).strip()
FORK_BASE = '1eebc1a2892e1c89776a0d7a10691f8dac8d9796'  # crawl 0.34.1
DONOR_DIRS = [os.path.expanduser('~/donors'), '/home/user/donors']


def git(*args, cwd=ROOT):
    return subprocess.check_output(['git', *args], cwd=cwd, text=True)


def parse_sources():
    text = open(os.path.join(ROOT, 'SOURCES.md'), encoding='utf-8').read()
    repos = re.findall(r'Repo:\s*(https://\S+?)\s*@\s*([0-9a-f]{40})', text)
    globs = []
    for line in text.splitlines():
        if not line.startswith('|'):
            continue
        cells = [c.strip() for c in line.strip('|').split('|')]
        if len(cells) < 2:
            continue
        for pattern in re.findall(r'`([^`]+)`', cells[1]):
            globs.append(pattern)
    return repos, globs


def covered(path, globs):
    for pattern in globs:
        p = pattern.rstrip('/')
        if pattern.endswith('/') and (path + '/').startswith(p + '/'):
            return True
        if fnmatch.fnmatchcase(path, p) or path == p:
            return True
    return False


def blob_hashes_of_dir(directory):
    out = git('ls-files', '-s', cwd=directory)
    return {line.split()[1] for line in out.splitlines() if line}


def donor_hashes(repos, fetch):
    hashes = set()
    tmp = None
    for url, commit in repos:
        name = url.rstrip('/').split('/')[-1].removesuffix('.git')
        path = next((os.path.join(d, name) for d in DONOR_DIRS if os.path.isdir(os.path.join(d, name, '.git'))), None)
        if path is None and fetch:
            tmp = tmp or tempfile.mkdtemp()
            path = os.path.join(tmp, name)
            subprocess.check_call(['git', 'init', '-q', path])
            subprocess.check_call(['git', '-C', path, 'fetch', '-q', '--depth', '1', url, commit])
            subprocess.check_call(['git', '-C', path, 'checkout', '-q', 'FETCH_HEAD'])
        if path is None:
            print(f'note: donor {name} not available locally; skipped (use --fetch)')
            continue
        hashes |= blob_hashes_of_dir(path)
    return hashes


def main():
    fetch = '--fetch' in sys.argv or os.environ.get('CI') == 'true'
    staged = '--staged' in sys.argv
    repos, globs = parse_sources()
    errors = []

    tracked = [l for l in git('ls-files').splitlines() if l]
    if staged:
        tracked = sorted(set(tracked) | set(git('diff', '--cached', '--name-only', '--diff-filter=AM').split()))
    for pattern in globs:
        if not any(covered(path, [pattern]) for path in tracked):
            errors.append(f'SOURCES.md lists `{pattern}` but no file matches it')

    upstream = {line.split()[2] for line in git('ls-tree', '-r', FORK_BASE).splitlines()}
    donors = donor_hashes(repos, fetch) - upstream
    if staged:
        entries = git('ls-files', '-s', '--', *git('diff', '--cached', '--name-only', '--diff-filter=AM').split()).splitlines() \
            if git('diff', '--cached', '--name-only', '--diff-filter=AM').strip() else []
    else:
        entries = git('ls-files', '-s').splitlines()
    for line in entries:
        meta, path = line.split('\t', 1)
        blob = meta.split()[1]
        if blob in donors and not covered(path, globs):
            errors.append(f'{path} is identical to a donor file but is not logged in SOURCES.md')

    if errors:
        print('Borrowed-code check FAILED:')
        for e in errors:
            print('  - ' + e)
        print('Log the source, license and paths in SOURCES.md (see CLAUDE.md).')
        sys.exit(1)
    print(f'Borrowed-code check passed ({len(repos)} donor repos, {len(globs)} logged paths).')


if __name__ == '__main__':
    main()
