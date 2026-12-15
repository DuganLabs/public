// Safe writes for PM source files (cards, briefs, product.md). duganlabs T64 / brief F36.
//
// Why: fs.writeFileSync truncates the target in place and then writes, so a process killed or a write that fails
// midway leaves the file empty or partial (reproduced on the Tower: killing node during a large writeFileSync left a
// 0-byte file). Every write here goes to a temp file in the same directory, is flushed to disk, and is renamed over
// the target, so the target is always either the old bytes or the new bytes.
// Before writing, the planned outputs are checked together: an empty output is always refused, and an output
// shorter than the file it replaces is refused unless the caller marks that file as intentionally edited or passes
// --allow-shrink. Callers plan every write first, so a refusal leaves the tree untouched.
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/** Brief F36: an existing file may not get shorter at all unless it is intentionally edited or --allow-shrink is passed. */
export const shrinkLimit = () => 0;

const bytes = (s) => new TextEncoder().encode(s).length;

/** Check planned writes. plans: [{ path, text, intentional }]. Returns refusal messages (empty = ok). */
export function checkWrites(plans, { allowShrink = false } = {}) {
  const problems = [];
  for (const { path, text, intentional } of plans) {
    if (typeof text !== 'string' || text.trim() === '') {
      problems.push(path + ': refusing to write empty content');
      continue;
    }
    if (!existsSync(path)) continue;
    const prev = readFileSync(path).length;
    const lost = prev - bytes(text);
    if (lost > shrinkLimit(prev) && !intentional && !allowShrink) {
      problems.push(path + ': refusing to shrink ' + prev + ' -> ' + bytes(text) + ' bytes; pass --allow-shrink if this is intended');
    }
  }
  return problems;
}

let counter = 0;
/** Write text to path atomically (temp file in the same directory, fsync, rename). Returns true when bytes changed. */
export function atomicWrite(path, text) {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false;
  const tmp = join(dirname(path), '.' + basename(path) + '.' + process.pid + '.' + (++counter) + '.tmp');
  let fd;
  try {
    fd = openSync(tmp, 'wx');
    const buf = new TextEncoder().encode(text);
    let off = 0;
    while (off < buf.length) off += writeSync(fd, buf, off, buf.length - off);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, path);
  } catch (err) {
    if (fd !== undefined) try { closeSync(fd); } catch { /* already closed */ }
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* best effort */ }
    throw err;
  }
  return true;
}

/** Check every planned write, then write only the files whose bytes change. On refusal nothing is written. */
export function safeWriteAll(plans, opts = {}) {
  const refused = checkWrites(plans, opts);
  if (refused.length) return { written: [], refused };
  const written = [];
  for (const { path, text } of plans) if (atomicWrite(path, text)) written.push(path);
  return { written, refused };
}
