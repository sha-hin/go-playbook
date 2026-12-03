// Formats every Go block in the lessons with gofmt, in place, so the code on the site is exactly
// what gofmt produces. Run it before check-go.mjs whenever you change Go code.
//
//   node build/fmt-go.mjs
//
// A block's code is replaced where it appears verbatim in its lesson file (inside String.raw`…`).
// A fragment is formatted only if it parses on its own (whole declarations); a piece of a function
// body is left as written.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { codeBlocks, langOf } from './blocks.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'content', 'lessons');
let changed = 0;
const problems = [];

for (const name of readdirSync(DIR).filter(f => f.endsWith('.mjs')).sort()) {
  const file = join(DIR, name);
  let src = readFileSync(file, 'utf8');
  const lesson = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)).default;
  for (const b of codeBlocks(lesson)) {
    if (langOf(b) !== 'go' || (b.fragment && /^\s/.test(b.code))) continue;
    const fmt = spawnSync('gofmt', [], { input: b.code.replace(/\n?$/, '\n'), encoding: 'utf8' });
    if (fmt.status !== 0) { if (!b.fragment && !b.broken) problems.push(`${name}: gofmt failed:\n${fmt.stderr}`); continue; }
    const out = fmt.stdout.replace(/\n$/, '');
    if (out === b.code.replace(/\n$/, '')) continue;
    if (!src.includes(b.code) && src.includes(out)) continue;
    if (src.includes(b.code)) { src = src.split(b.code).join(out); changed++; continue; }
    // Go code with backticks (struct tags, raw strings) is written with ´ inside String.raw and turned
    // into backticks by the lesson's go`…` helper; match it in that form.
    const tick = t => t.replaceAll('`', '´');
    if (src.includes(tick(out))) continue;
    if (src.includes(tick(b.code))) { src = src.split(tick(b.code)).join(tick(out)); changed++; continue; }
    problems.push(`${name}: a block's code is not written verbatim in the file; format it by hand:\n${b.code.slice(0, 120)}…`);
  }
  writeFileSync(file, src);
}

if (problems.length) { console.error(problems.join('\n\n')); process.exit(1); }
console.log(`gofmt: ${changed} block${changed === 1 ? '' : 's'} reformatted.`);
