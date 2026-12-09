// Compiles adapter/sponsor/sponsor.ink to sponsor.ink.json with inkjs's
// compiler (MIT, no .NET needed). Run after editing the story:
//   node games/dcss/scripts/compile-ink.mjs
// The unit tests fail if the JSON is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Compiler } from 'inkjs/full';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'adapter', 'sponsor');
export function compileSponsorInk() {
  const source = readFileSync(join(dir, 'sponsor.ink'), 'utf8');
  const compiler = new Compiler(source);
  const story = compiler.Compile();
  if (compiler.errors.length) throw new Error(compiler.errors.join('\n'));
  return story.ToJson();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(dir, 'sponsor.ink.json'), compileSponsorInk() + '\n');
  console.log('wrote sponsor.ink.json');
}
