'use strict';
/* Check the shipped sources, including the standalone pages and inline SVG.
   Leave the document title and genuine business fields alone. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, plan } = require('../scripts/pages-site.js');

function nativeHint(line) {
  if (/^\s*(?:\/\/|\* |\/\*|<!--)/.test(line)) return false;
  if (/\b(?:setAttribute(?:NS)?|toggleAttribute|setAttributeNode|createAttribute)\s*\(\s*(?:null\s*,\s*)?['"\x60]title['"\x60]|\battr\([^,]+,\s*['"\x60]title['"\x60]\s*,/i.test(line)) return true;
  // These records store post names. All other writes need a deliberate review.
  const code = line.replace(/\b(?:document|tkState|igState(?:\.yt)?|issue)\.title\s*=(?!=)/g, '');
  if (/(?:\.title|\[\s*['"\x60]title['"\x60]\s*\])\s*=(?!=)/i.test(code)) return true;
  if (/(?<!\?)<title\b/i.test(code) && !/^\s*<title>[^<]*<\/title>\s*$/i.test(code)) return true;
  for (const match of code.matchAll(/(?<![\w.:-])title\s*=(?!=)\s*(?=["'\\\x60])/gi)) {
    const before = code.slice(0, match.index);
    if (/\b(?:var|let|const)\s+$/.test(before)) continue;
    return true;
  }
  return /<[a-z][^<>]*\stitle\s*=\s*[^=>\s]/i.test(code);
}

// Include split DOM writes and a title attribute whose value begins on another line.
// Inspect only the unfinished expression so an unrelated comment cannot hide the next line.
function acrossLines(lines, i) {
  if (!/(?:\b(?:setAttribute(?:NS)?|toggleAttribute|createAttribute|attr|title)\b|\[\s*['"]title['"]\s*\])\s*(?:\(\s*(?:null\s*,)?|=)?\s*$/i.test(lines[i])) return false;
  const rest = lines.slice(i + 1, i + 5).join(' ').trimStart();
  if (!/^(?:[=(]|null\s*,|['"\x60])/.test(rest)) return false;
  return nativeHint(lines[i] + ' ' + rest.split(';')[0]);
}
assert(acrossLines(['el.setAttribute(', "  'title', label);"], 0));
assert(acrossLines(['el.setAttributeNS(null,', '  "title", x);'], 0));
assert(acrossLines(['<button title=', '  "Send">'], 0));
assert(acrossLines(['el.title', '  = hint;'], 0));
assert(!acrossLines(['const title =', "  'Example';"], 0));

for (const line of ['<button title="Redo">', "' title=\"' + text", 'node.title = hint', 'el["title"] = x',
  "attr(label, 'title', value)", "a.setAttribute('TITLE', hint)", '<svg><circle><title>point</title></circle></svg>']) {
  assert(nativeHint(line), 'rule misses ' + line);
}
for (const line of ['<title>Page</title>', 'document.title = name', 'const title = "Card"', '<button data-tip="Redo" data-title="label">', 'row.title === name']) {
  assert(!nativeHint(line), 'false positive ' + line);
}

const files = plan(ROOT).files.filter(file => /\.(?:[cm]?js|html|svg)$/.test(file) &&
  file !== 'index.html' && !/^js\/sv-/.test(file));
for (const file of fs.readdirSync(path.join(ROOT, 'src/index'))) {
  if (file.endsWith('.part')) files.push('src/index/' + file);
}
const hits = [];
for (const file of files) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (/<svg\b(?:(?!<\/svg>)[\s\S])*<title\b/i.test(source)) hits.push(file + ' (SVG)');
  const lines = source.split(/\r?\n/);
  for (const [i, line] of lines.entries()) if (nativeHint(line) || acrossLines(lines, i)) hits.push(file + ':' + (i + 1));
}
assert(files.some(f => f.includes('195-review-stage')) && files.includes('hub/hub-ads.js'));
assert.deepEqual(hits, [], 'Use data-tip or data-prod-tip and give icon-only buttons an accessible name. Check ' + hits.join(', '));
console.log('No native tooltips in ' + files.length + ' published source files.');
