// Shared by the checker and the build: which code blocks are Go, and the key their recorded result
// is stored under. Change a block in any way that matters and its key changes, so the build refuses
// to show a stale compiler error or output.

import { createHash } from 'node:crypto';

// Every block with code, in reading order, wherever it sits in a lesson.
export function codeBlocks(lesson) {
  const out = [];
  const walk = o => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    if (typeof o.code === 'string') out.push(o);
    for (const [k, v] of Object.entries(o)) if (k !== 'code' && k !== 'files') walk(v);
  };
  walk(lesson);
  return out;
}

export const langOf = b => b.lang || 'go';
export const goBlocks = lesson => codeBlocks(lesson).filter(b => langOf(b) === 'go' && !b.fragment);

// The file inside the module: the shown path without its note and without the module's folder,
// e.g. "logstat/main.go (before)" → "main.go".
// The last part of the module path: the folder and the binary's name (github.com/you/logstat → logstat).
export const moduleBase = b => (b.app ? 'app' : (b.module || 'hello')).split('/').pop();

export const filePathOf = b => {
  const p = (b.path || 'main.go').replace(/ \(.*\)$/, '').trim();
  const dir = `${moduleBase(b)}/`;
  return p.startsWith(dir) ? p.slice(dir.length) : p;
};

export const blockKey = b => createHash('sha256').update(JSON.stringify({
  code: b.code, file: filePathOf(b), module: b.module || 'hello', deps: b.deps || [], files: b.files || {},
  broken: !!b.broken, expect: b.expect || null, run: b.run || null, test: b.test || null, db: b.db || null,
  lint: b.lint || null,
  ...(b.app ? { app: true, remove: b.remove || [] } : {}),
})).digest('hex').slice(0, 16);
