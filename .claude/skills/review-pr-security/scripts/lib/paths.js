// Shared by the review-pr-security scripts. Not run on its own.
const fs = require('node:fs');
const path = require('node:path');
const { Stop } = require('./git.js');

const KEY = /^(pr-\d+|local-[0-9a-f]{7})$/;
// Bidirectional controls, zero-width characters, the BOM, and C0 controls other than tab.
const INVISIBLE = /[‪-‮⁦-⁩​-‏⁠﻿\u0000-\u0008\u000A-\u001F]/g;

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

function visible(text) {
  return text.replace(INVISIBLE, (c) => `<U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}>`);
}

function truncate(text, max) {
  const clean = visible(text);
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

module.exports = { workDir, writeFile, removeDir, visible, truncate };
