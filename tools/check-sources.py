#!/usr/bin/env python3
"""Fails when borrowed code is not logged in SOURCES.md.

Rules
1. Every path or glob in SOURCES.md's "Paths here" column must match at
   least one file in the checked snapshot (no stale entries).
2. Every file in the snapshot that is byte-identical to a file in a donor
   repository (one listed in SOURCES.md as "Repo: <url> @ <40-hex commit>")
   at that recorded commit must be covered by a "Paths here" entry. Files
   identical to the upstream game at the fork point are covered by the fork.
3. Every SOURCES.md line that names a "Repo:" must carry a full 40-hex commit.

Snapshot
- default: the committed tree at HEAD, with HEAD's SOURCES.md (CI).
- --staged: the Git index, with the index's SOURCES.md (pre-commit). Unstaged
  edits to SOURCES.md or to files never count.

Donors are compared at the recorded commit using Git tree data (blob ids from
`git ls-tree`), never a checkout or index, so a donor clone at another
revision is fine as long as it contains the recorded commit. A donor commit is
looked up in: this repository's objects; ~/donors/<name> or
/home/user/donors/<name>; the cache <git-dir>/check-sources-donors.git.
With --fetch (and always in CI, CI=true) a missing commit is fetched into the
cache (trees only); if that fails the check FAILS. Without --fetch a missing
donor makes the result INCOMPLETE (stated, never reported as a pass); run with
--fetch once to fill the cache, or let CI check.

Not detected: modified or partial copies (a function, a few lines, an edited
file). The reviewer (AGENTS.md) checks those by hand.

Exit status: 0 passed or incomplete (see output), 1 failed, 2 usage/setup error.
"""
import fnmatch
import os
import re
import subprocess
import sys

FORK_BASE = '1eebc1a2892e1c89776a0d7a10691f8dac8d9796'  # crawl 0.34.1
DONOR_DIRS = [os.path.expanduser('~/donors'), '/home/user/donors']
FETCH_TIMEOUT = 600
# Never let our own git calls trigger auto-gc in a cache that holds trees only.
GIT_SAFE = ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false']
# Set by git for hooks (e.g. an absolute GIT_INDEX_FILE in a linked worktree): they describe this repository
# and must not leak into commands run in a donor clone or the cache.
REPO_ENV = ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
            'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_PREFIX', 'GIT_SHALLOW_FILE', 'GIT_GRAFT_FILE',
            'GIT_NO_REPLACE_OBJECTS', 'GIT_REPLACE_REF_BASE')


class SetupError(Exception):
    pass


def git(*args, cwd, check=True, timeout=None, foreign=False):
    """Run git in this repository, or (foreign=True) in a donor clone or the cache."""
    # GIT_NO_LAZY_FETCH: probing for a donor commit in a partial clone (CI) must not ask origin for it.
    env = {k: v for k, v in os.environ.items() if not (foreign and k in REPO_ENV)}
    env['GIT_NO_LAZY_FETCH'] = '1'
    r = subprocess.run(['git', *GIT_SAFE, *args], cwd=cwd, capture_output=True, timeout=timeout, env=env)
    if check and r.returncode != 0:
        raise SetupError(f'git {" ".join(args)} failed: {r.stderr.decode(errors="replace").strip()}')
    return r


def split_z(data):
    return [x for x in data.decode('utf-8', errors='surrogateescape').split('\0') if x]


# ---- snapshot -------------------------------------------------------------

def snapshot(root, staged):
    """Return (SOURCES.md text, {path: blob id}) for the index or HEAD."""
    files = {}
    if staged:
        for entry in split_z(git('ls-files', '-s', '-z', cwd=root).stdout):
            meta, path = entry.split('\t', 1)
            mode, blob, stage = meta.split()
            if mode != '160000' and stage == '0':
                files[path] = blob
        spec = ':SOURCES.md'
    else:
        for entry in split_z(git('ls-tree', '-r', '-z', 'HEAD', cwd=root).stdout):
            meta, path = entry.split('\t', 1)
            _mode, kind, blob = meta.split()
            if kind == 'blob':
                files[path] = blob
        spec = 'HEAD:SOURCES.md'
    r = git('show', spec, cwd=root, check=False)
    if r.returncode != 0:
        raise SetupError(f'SOURCES.md is missing from {"the index" if staged else "HEAD"}')
    return r.stdout.decode('utf-8'), files


def parse_sources(text):
    repos, errors, globs = [], [], []
    for line in text.splitlines():
        if 'Repo:' in line:
            m = re.search(r'Repo:\s*(https://\S+?)\s*@\s*([0-9a-f]{40})\b', line)
            if m:
                repos.append((m.group(1), m.group(2)))
            else:
                errors.append(f'SOURCES.md donor line lacks "Repo: https://... @ <40-hex commit>": {line.strip()}')
        if not line.startswith('|'):
            continue
        cells = [c.strip() for c in line.strip('|').split('|')]
        if len(cells) >= 2:
            globs.extend(re.findall(r'`([^`]+)`', cells[1]))
    return repos, globs, errors


def covered(path, globs):
    for pattern in globs:
        p = pattern.rstrip('/')
        if pattern.endswith('/') and (path + '/').startswith(p + '/'):
            return True
        if fnmatch.fnmatchcase(path, p) or path == p:
            return True
    return False


# ---- donors ---------------------------------------------------------------

def has_commit(commit, cwd=None, git_dir=None, foreign=True):
    args = ['--git-dir', git_dir] if git_dir else []
    return git(*args, 'cat-file', '-e', f'{commit}^{{tree}}', cwd=cwd or '/', check=False,
               foreign=foreign).returncode == 0


def tree_blobs(commit, cwd=None, git_dir=None, foreign=True):
    args = ['--git-dir', git_dir] if git_dir else []
    out = git(*args, 'ls-tree', '-r', '-z', commit, cwd=cwd or '/', foreign=foreign).stdout
    return {meta.split()[2] for meta, _ in (e.split('\t', 1) for e in split_z(out)) if meta.split()[1] == 'blob'}


def in_this_repo(root, commit):
    # In a partial clone (CI) asking for an absent object costs seconds of CPU even with lazy fetch off,
    # so only probe commits that are in this repository's history there.
    partial = git('config', '--get-regexp', r'^(extensions\.partialclone|remote\..*\.promisor)$',
                  cwd=root, check=False).stdout.strip()
    if partial and commit not in git('rev-list', '--all', cwd=root).stdout.decode().split():
        return False
    return has_commit(commit, cwd=root, foreign=False)


def cache_dir(root):
    common = git('rev-parse', '--git-common-dir', cwd=root).stdout.decode().strip()
    return os.path.join(root, common, 'check-sources-donors.git')


def locate_donor(root, name, commit, donor_dirs, cache):
    """Where the recorded commit's tree can be read, or None."""
    if in_this_repo(root, commit):
        return {'cwd': root, 'foreign': False}, 'this repository'
    for d in donor_dirs:
        path = os.path.join(d, name)
        if os.path.isdir(path) and has_commit(commit, cwd=path):
            return {'cwd': path}, path
    if os.path.isdir(cache) and has_commit(commit, git_dir=cache):
        return {'git_dir': cache}, 'cache'
    return None, None


def fetch_donor(url, commit, cache):
    if not os.path.isdir(cache):
        git('init', '-q', '--bare', cache, cwd='/', foreign=True)
    r = git('--git-dir', cache, 'fetch', '-q', '--no-tags', '--depth', '1', '--filter=blob:none',
            url, f'{commit}:refs/donors/{commit}', cwd='/', check=False, timeout=FETCH_TIMEOUT, foreign=True)
    if r.returncode != 0:
        return r.stderr.decode(errors='replace').strip() or f'exit {r.returncode}'
    if not has_commit(commit, git_dir=cache):
        return 'fetch succeeded but the recorded commit is still unavailable'
    return None


# ---- check ----------------------------------------------------------------

def check(root, staged=False, fetch=False, fork_base=FORK_BASE, donor_dirs=DONOR_DIRS, cache=None):
    """Return (status, lines); status is 'passed', 'incomplete' or 'failed'."""
    cache = cache or cache_dir(root)
    text, files = snapshot(root, staged)
    repos, globs, errors = parse_sources(text)
    lines = [f'Borrowed-code check of {"the staged index" if staged else "HEAD"} '
             f'({len(repos)} donor repos, {len(globs)} logged paths)']

    paths = sorted(files)
    for pattern in globs:
        if not any(covered(path, [pattern]) for path in paths):
            errors.append(f'SOURCES.md lists `{pattern}` but no file matches it')

    if not has_commit(fork_base, cwd=root, foreign=False):
        raise SetupError(f'fork base {fork_base} is not in this repository (fetch full history)')
    upstream = tree_blobs(fork_base, cwd=root, foreign=False)

    donors, missing = set(), []
    for url, commit in repos:
        name = url.rstrip('/').split('/')[-1].removesuffix('.git')
        where, label = locate_donor(root, name, commit, donor_dirs, cache)
        if where is None and fetch:
            err = fetch_donor(url, commit, cache)
            if err:
                errors.append(f'donor {name} @ {commit[:12]}: could not fetch the recorded commit: {err}')
                continue
            where, label = {'git_dir': cache}, 'fetched'
        if where is None:
            missing.append(name)
            lines.append(f'  donor {name} @ {commit[:12]}: NOT CHECKED (recorded commit not available locally)')
            continue
        donors |= tree_blobs(commit, **where)
        lines.append(f'  donor {name} @ {commit[:12]}: checked ({label})')
    donors -= upstream

    for path in paths:
        if files[path] in donors and not covered(path, globs):
            errors.append(f'{path} is identical to a donor file but is not logged in SOURCES.md')

    if errors:
        lines.append('Borrowed-code check FAILED:')
        lines += ['  - ' + e for e in errors]
        lines.append('Log the source, license and paths in SOURCES.md (see CLAUDE.md).')
        return 'failed', lines
    lines.append('Modified or partial copies are not detected; the reviewer checks those (AGENTS.md).')
    if missing:
        lines.append(f'Borrowed-code check INCOMPLETE (not a pass): donors not checked: {", ".join(missing)}. '
                     'Run `python3 tools/check-sources.py --fetch` to check them; CI always does.')
        return 'incomplete', lines
    lines.append('Borrowed-code check passed.')
    return 'passed', lines


def main(argv):
    unknown = [a for a in argv if a not in ('--staged', '--fetch')]
    if unknown:
        print(f'usage: check-sources.py [--staged] [--fetch]; unknown: {" ".join(unknown)}', file=sys.stderr)
        return 2
    fetch = '--fetch' in argv or os.environ.get('CI') == 'true'
    try:
        root = git('rev-parse', '--show-toplevel', cwd=os.getcwd()).stdout.decode().strip()
        status, lines = check(root, staged='--staged' in argv, fetch=fetch)
    except (SetupError, subprocess.TimeoutExpired) as e:
        print(f'Borrowed-code check FAILED to run: {e}', file=sys.stderr)
        return 2
    print('\n'.join(lines))
    return 1 if status == 'failed' else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
