// Shared by the review-pr-security scripts. Not run on its own.
const fs = require('node:fs');
const path = require('node:path');
const { Stop } = require('./git.js');

const KEY = /^(pr-\d+|local-[0-9a-f]{7})$/;
// Bidirectional controls, zero-width characters, the BOM, C0 controls other than tab, C1 controls, the line and
// paragraph separators, Unicode tag characters and the Hangul and Mongolian fillers (code point ranges, so this
// file holds no invisible characters itself).
const INVISIBLE_RANGES = [[0x202A, 0x202E], [0x2066, 0x2069], [0x200B, 0x200F], [0x2060, 0x2060], [0xFEFF, 0xFEFF], [0x00, 0x08], [0x0A, 0x1F],
  [0x80, 0x9F], [0x061C, 0x061C], [0x2028, 0x2029], [0xE0000, 0xE007F], [0x3164, 0x3164], [0x180E, 0x180E], [0x115F, 0x1160], [0xFFA0, 0xFFA0]];
// The u flag makes the expression match whole code points, so a tag character is one match, not two surrogates.
const INVISIBLE = new RegExp(`[${INVISIBLE_RANGES.map(([a, b]) => String.fromCodePoint(a) + '-' + String.fromCodePoint(b)).join('')}]`, 'gu');

function rootDir() {
  return path.resolve('temp/review-pr-security');
}

function workDir(key) {
  if (typeof key !== 'string' || !KEY.test(key)) {
    throw new Stop(`Invalid work folder key: ${visible(String(key))}`);
  }
  return path.join(rootDir(), key);
}

function writeFile(file, text) {
  const relative = path.relative(rootDir(), path.resolve(file));
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Stop(`Refusing to write outside temp/review-pr-security/: ${visible(String(file))}`);
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, text);
}

function removeDir(key) {
  fs.rmSync(workDir(key), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}

/**
 * @param {string} text
 * @param {{keepNewlines?: boolean}} [opts] keepNewlines keeps `\n` (after turning `\r\n` into `\n`), for multi-line PR text.
 * @returns {string} The text with hidden, bidirectional and control characters written as `<U+XXXX>`.
 */
function visible(text, opts = {}) {
  const source = opts.keepNewlines ? text.replace(/\r\n/g, '\n') : text;
  return source.replace(INVISIBLE, (c) => (opts.keepNewlines && c === '\n'
    ? c
    : `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`));
}

function truncate(text, max, opts = {}) {
  const clean = visible(text, opts);
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

module.exports = { workDir, writeFile, removeDir, visible, truncate };
