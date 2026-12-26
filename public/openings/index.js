import white from './white.js';
import queens from './queens.js';
import black from './black.js';
/* "e4 {why} e5" -> [{san, note}] */
export function parse(text) {
  const out = [];
  for (const [, note, san] of text.matchAll(/\{([^}]*)\}|(\S+)/g)) if (san) out.push({ san, note: '' }); else out.at(-1).note = note;
  return out;
}
export const COURSES = [...white, ...queens, ...black].map(c => ({ ...c, lines: c.lines.map(([id, side, name, when, text, q, right, wrong]) => ({ id, side, name, when, moves: parse(text), q, right, wrong })) }));
