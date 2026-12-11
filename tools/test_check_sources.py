#!/usr/bin/env python3
"""Regression tests for tools/check-sources.py. Offline; run: python3 tools/test_check_sources.py

Each test builds throwaway Git repositories: a project whose first commit stands in for the fork base, and
a donor whose URL https://donor.test/<name> is rewritten (url.insteadOf) to a local bare repository.
"""
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.dont_write_bytecode = True  # no tools/__pycache__ in the work tree
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('check_sources', os.path.join(HERE, 'check-sources.py'))
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)

ID = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null']


def run(*args, cwd):
    return subprocess.run(['git', *ID, *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def write(root, path, text):
    full = os.path.join(root, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w') as f:
        f.write(text)


class Fixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        # Donor "lib": commit D1 (pinned) then D2 (where a local clone is checked out).
        self.remote = os.path.join(self.tmp, 'remote', 'lib')
        os.makedirs(self.remote)
        run('init', '-q', cwd=self.remote)
        write(self.remote, 'src/a.c', 'donor a, pinned revision\n')
        write(self.remote, 'src/b.c', 'donor b\n')
        write(self.remote, 'src/up.c', 'shared with upstream\n')
        run('add', '-A', cwd=self.remote)
        run('commit', '-qm', 'D1', cwd=self.remote)
        self.d1 = run('rev-parse', 'HEAD', cwd=self.remote)
        write(self.remote, 'src/a.c', 'donor a, later revision\n')
        run('commit', '-qam', 'D2', cwd=self.remote)
        self.d2 = run('rev-parse', 'HEAD', cwd=self.remote)
        run('config', 'uploadpack.allowAnySHA1InWant', 'true', cwd=self.remote)
        run('config', 'uploadpack.allowFilter', 'true', cwd=self.remote)
        # https://donor.test/<x> -> file://<tmp>/remote/<x>, for every git process the checker starts.
        env = {'GIT_CONFIG_COUNT': '1', 'GIT_CONFIG_KEY_0': f'url.file://{self.tmp}/remote/.insteadOf',
               'GIT_CONFIG_VALUE_0': 'https://donor.test/'}
        patcher = mock.patch.dict(os.environ, env)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.donor_dirs = [os.path.join(self.tmp, 'donors')]
        os.makedirs(self.donor_dirs[0])
        # Project: fork-base commit, then a SOURCES.md pinning the donor at D1.
        self.root = os.path.join(self.tmp, 'proj')
        os.makedirs(self.root)
        run('init', '-q', cwd=self.root)
        write(self.root, 'upstream/up.c', 'shared with upstream\n')
        run('add', '-A', cwd=self.root)
        run('commit', '-qm', 'fork base', cwd=self.root)
        self.fork_base = run('rev-parse', 'HEAD', cwd=self.root)
        self.set_sources([], commit=True)

    # helpers
    def sources_text(self, paths, pin=None):
        cells = ' '.join(f'`{p}`' for p in paths)
        return ('# SOURCES\n\n- Lib — Repo: https://donor.test/lib @ ' + (pin or self.d1) + '\n\n'
                '| Source | Paths here | License |\n|---|---|---|\n'
                f'| Lib | {cells} | MIT |\n')

    def set_sources(self, paths, commit=False, stage=True, pin=None):
        write(self.root, 'SOURCES.md', self.sources_text(paths, pin))
        if stage or commit:
            run('add', 'SOURCES.md', cwd=self.root)
        if commit:
            run('commit', '-qm', 'sources', cwd=self.root)

    def add(self, path, text, commit=True):
        write(self.root, path, text)
        run('add', path, cwd=self.root)
        if commit:
            run('commit', '-qm', 'add ' + path, cwd=self.root)

    def local_clone(self):
        run('clone', '-q', self.remote, os.path.join(self.donor_dirs[0], 'lib'), cwd=self.tmp)

    def check(self, staged=False, fetch=False):
        return cs.check(self.root, staged=staged, fetch=fetch, fork_base=self.fork_base,
                        donor_dirs=self.donor_dirs)

    def assertStatus(self, result, status, text=None):
        got, lines = result
        out = '\n'.join(lines)
        self.assertEqual(got, status, out)
        if text:
            self.assertIn(text, out)
        return out


class Rules(Fixture):
    def setUp(self):
        super().setUp()
        self.local_clone()

    def test_unlogged_identical_copy_rejected(self):
        self.add('game/a.c', 'donor a, pinned revision\n')
        self.assertStatus(self.check(), 'failed', 'game/a.c is identical to a donor file')

    def test_logged_identical_copy_accepted(self):
        self.add('game/a.c', 'donor a, pinned revision\n', commit=False)
        self.set_sources(['game/'], commit=True)
        self.assertStatus(self.check(), 'passed', 'Borrowed-code check passed.')

    def test_stale_logged_path_rejected(self):
        self.set_sources(['game/gone.c'], commit=True)
        self.assertStatus(self.check(), 'failed', 'lists `game/gone.c` but no file matches it')

    def test_modified_copy_not_detected_and_limitation_stated(self):
        self.add('game/a.c', 'donor a, pinned revision\nplus one local line\n')
        self.assertStatus(self.check(), 'passed', 'Modified or partial copies are not detected')

    def test_upstream_identical_file_exempt(self):
        self.add('elsewhere/up.c', 'shared with upstream\n')
        self.assertStatus(self.check(), 'passed')

    def test_pinned_copy_detected_despite_other_local_checkout(self):
        # Local clone is checked out at D2, where a.c differs; the pinned D1 content must still be found.
        self.assertEqual(run('rev-parse', 'HEAD', cwd=os.path.join(self.donor_dirs[0], 'lib')), self.d2)
        self.add('game/a.c', 'donor a, pinned revision\n')
        self.assertStatus(self.check(), 'failed', 'game/a.c is identical to a donor file')

    def test_later_unpinned_revision_not_attributed(self):
        self.add('game/a.c', 'donor a, later revision\n')
        self.assertStatus(self.check(), 'passed')

    def test_malformed_donor_pin_rejected(self):
        self.set_sources([], commit=True, pin='abc1234')
        self.assertStatus(self.check(), 'failed', 'lacks "Repo: https://... @ <40-hex commit>"')


class Staged(Fixture):
    def setUp(self):
        super().setUp()
        self.local_clone()

    def test_unstaged_source_log_rejected(self):
        self.add('game/a.c', 'donor a, pinned revision\n', commit=False)
        self.set_sources(['game/'], stage=False)  # logged in the working tree only
        self.assertStatus(self.check(staged=True), 'failed', 'game/a.c is identical to a donor file')
        run('add', 'SOURCES.md', cwd=self.root)
        self.assertStatus(self.check(staged=True), 'passed')

    def test_staged_blob_checked_not_working_copy(self):
        self.add('game/a.c', 'donor a, pinned revision\n', commit=False)
        write(self.root, 'game/a.c', 'edited after staging\n')
        self.assertStatus(self.check(staged=True), 'failed', 'game/a.c is identical to a donor file')

    def test_hook_environment_not_used_for_donor_clone(self):
        # git exports these to hooks; in a linked worktree GIT_INDEX_FILE is absolute.
        gd = run('rev-parse', '--absolute-git-dir', cwd=self.root)
        env = {'GIT_DIR': gd, 'GIT_WORK_TREE': self.root, 'GIT_INDEX_FILE': os.path.join(gd, 'index')}
        self.add('notes.txt', 'our own new file\n', commit=False)
        with mock.patch.dict(os.environ, env):
            out = self.assertStatus(self.check(staged=True), 'passed')
            self.assertIn('checked (' + os.path.join(self.donor_dirs[0], 'lib') + ')', out)
            self.add('game/a.c', 'donor a, pinned revision\n', commit=False)
            self.assertStatus(self.check(staged=True), 'failed', 'game/a.c is identical to a donor file')

    def test_temporary_index_from_git_commit_is_checked(self):
        # `git commit -a` / `git commit <path>` hand the hook a temporary index via GIT_INDEX_FILE.
        gd = run('rev-parse', '--absolute-git-dir', cwd=self.root)
        tmp_index = os.path.join(gd, 'tmp-index')
        shutil.copy(os.path.join(gd, 'index'), tmp_index)
        write(self.root, 'game/a.c', 'donor a, pinned revision\n')
        with mock.patch.dict(os.environ, {'GIT_INDEX_FILE': tmp_index}):
            run('add', 'game/a.c', cwd=self.root)
            self.assertStatus(self.check(staged=True), 'failed', 'game/a.c is identical to a donor file')
        self.assertStatus(self.check(staged=True), 'passed')  # the real index never saw the file

    def test_rename_to_unlogged_path_rejected(self):
        self.add('game/a.c', 'donor a, pinned revision\n', commit=False)
        self.set_sources(['game/'], commit=True)
        os.makedirs(os.path.join(self.root, 'other'))
        run('mv', 'game/a.c', 'other/a.c', cwd=self.root)  # a rename (R), not an add, in `git diff --cached`
        out = self.assertStatus(self.check(staged=True), 'failed', 'other/a.c is identical to a donor file')
        self.assertIn('lists `game/` but no file matches it', out)


class Coverage(Fixture):
    def test_unavailable_donor_reported_incomplete(self):
        self.add('game/a.c', 'donor a, pinned revision\n')
        out = self.assertStatus(self.check(), 'incomplete', 'INCOMPLETE (not a pass): donors not checked: lib')
        self.assertNotIn('check passed', out)

    def test_local_clone_without_pinned_commit_is_incomplete(self):
        other = os.path.join(self.donor_dirs[0], 'lib')
        os.makedirs(other)
        run('init', '-q', cwd=other)
        write(other, 'src/a.c', 'donor a, pinned revision\n')
        run('add', '-A', cwd=other)
        run('commit', '-qm', 'unrelated history', cwd=other)
        self.add('game/a.c', 'donor a, pinned revision\n')
        self.assertStatus(self.check(), 'incomplete', 'lib @ ')

    def test_fetch_checks_pinned_commit_and_caches_it(self):
        self.add('game/a.c', 'donor a, pinned revision\n')
        self.assertStatus(self.check(fetch=True), 'failed', 'game/a.c is identical to a donor file')
        # Second run without --fetch uses the cache: complete, no network.
        self.assertStatus(self.check(), 'failed', 'checked (cache)')

    def test_fetch_failure_fails(self):
        self.set_sources([], commit=True, pin='0' * 40)  # commit the donor does not have
        self.assertStatus(self.check(fetch=True), 'failed', 'could not fetch the recorded commit')

    def test_unreachable_donor_fails_with_fetch(self):
        text = self.sources_text([]).replace('https://donor.test/lib', 'https://donor.test/missing')
        write(self.root, 'SOURCES.md', text)
        run('commit', '-qam', 'bad url', cwd=self.root)
        self.assertStatus(self.check(fetch=True), 'failed', 'donor missing @')


class Cli(unittest.TestCase):
    def test_ci_implies_fetch_and_exit_codes(self):
        seen = {}

        def fake(root, staged, fetch):
            seen.update(staged=staged, fetch=fetch)
            return status, ['x']
        with mock.patch.object(cs, 'check', fake), mock.patch.dict(os.environ, {'CI': 'true'}), \
                mock.patch('builtins.print'):
            for status, code in (('passed', 0), ('incomplete', 0), ('failed', 1)):
                self.assertEqual(cs.main(['--staged']), code)
                self.assertEqual(seen, {'staged': True, 'fetch': True})
        with mock.patch('builtins.print'):
            self.assertEqual(cs.main(['--nope']), 2)

    def test_missing_fork_base_is_setup_error(self):
        with tempfile.TemporaryDirectory() as d:
            run('init', '-q', cwd=d)
            write(d, 'SOURCES.md', '# SOURCES\n')
            run('add', '-A', cwd=d)
            run('commit', '-qm', 'x', cwd=d)
            with self.assertRaises(cs.SetupError):
                cs.check(d, fork_base='1' * 40, donor_dirs=[])


if __name__ == '__main__':
    unittest.main(verbosity=2)
