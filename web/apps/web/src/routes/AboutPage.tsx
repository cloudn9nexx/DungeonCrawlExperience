import { catalog } from '../app/catalog.ts';
import { REPOSITORY_URL, repositoryFileUrl } from '../app/config.ts';
import { href } from '../app/router.ts';

/** Text as a sentence: a closing period added unless it already ends in one. */
function sentence(text: string): string {
  return /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

export function AboutPage() {
  const launchable = catalog.games.filter((game) => game.license.report);
  return (
    <article className="page page--narrow prose">
      <h1 className="page-title">About</h1>
      <p>
        An original roguelike in development, built as a fork of Dungeon Crawl Stone Soup (GPL-2.0-or-later)
        and compiled to WebAssembly so it runs in the browser. The browser port is adapted from Rogue Archive
        (github.com/jackhale98/rogue_archive). Developed with extensive help from an AI coding assistant
        (Claude); the commit history shows which changes it wrote.
      </p>
      <h2>Privacy</h2>
      <p>
        There is no backend. The site is static files; games run on your device; saves and settings stay in
        your browser's storage. There are no accounts, analytics or telemetry.
      </p>
      <h2>Credits and licenses</h2>
      <p>
        The games belong to their authors and communities and are distributed under their own licenses. This game is
        distributed under GPL-2.0-or-later; the shell adapted from Rogue Archive was MIT-licensed.
      </p>
      <ul>
        {launchable.map((game) => (
          <li key={game.id}>
            <a href={href(`/games/${game.id}`)}>{game.title}</a>: {sentence(game.authors)} Code:{' '}
            {sentence(game.license.code)} Assets: {sentence(game.license.assets)}{' '}
            <a href={repositoryFileUrl(game.license.report!)}>Provenance report</a>
          </li>
        ))}
      </ul>
      <p>
        Interface typefaces: IBM Plex Mono and IBM Plex Sans, with Fraunces in the wordmark, all under the SIL
        Open Font License.{' '}
        <a href={repositoryFileUrl('licenses/THIRD_PARTY_NOTICES.md')}>All third-party notices</a>.
      </p>
      <h2>Source and contributions</h2>
      <p>
        The complete source, build scripts and porting guides are at{' '}
        <a href={REPOSITORY_URL}>{REPOSITORY_URL.replace('https://', '')}</a>. Under the AGPL and GPL, the
        corresponding source for every game build is available there, pinned to the exact upstream revision
        shown on each game's page.
      </p>
    </article>
  );
}
