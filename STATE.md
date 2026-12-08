# STATE

_Last updated: 2026-12-08 (setup task)_

## Where things stand
- **Game:** unmodified Dungeon Crawl Stone Soup 0.34.1, compiled to WebAssembly, running in the browser with
  phone touch controls. No gameplay changes yet. Player-visible name: placeholder "Working Title".
- **Code:** local repository ready; branch `setup/web-build` holds the browser build, CI, rules and docs on top
  of `main` (= upstream 0.34.1, untouched).
- **Tested (local build, emulated Pixel 7 phone in Chromium):** home page opens the start screen in ~2 s; new
  character created by taps; 3 turns played; save-and-quit, character listed after a page reload; no page
  errors. Unit tests 57/57, type check clean.
- **Not tested:** real phones, iPhone/Safari, desktop keyboard play beyond waiting a turn, the GitHub Actions
  workflow, the publish script, Render hosting, upstream DCSS's own engine test suite.

## Blocked (needs the creative director)
1. GitHub: this session has no GitHub access, so the repository cannot be created or pushed yet.
2. Render: no Render account connection yet, so nothing is hosted and there is no phone link yet.

## Links
- Game (main): not deployed yet
- Previews: not deployed yet
- Repository: not created yet

## Next after unblocking
Push `main` and `setup/web-build`, turn on branch protection for main, create the two Render static sites
(`site-main`, `site-previews`), confirm the Action builds and the preview loads on a phone, open the setup pull
request for the creative director to merge.

## Open questions for the creative director
- Game name (replaces "Working Title").
