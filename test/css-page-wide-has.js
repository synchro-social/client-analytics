'use strict';
/* A style rule that asks "is X somewhere in the page?" (body:has(#x)) is looked up again by the browser after every small
   change of the page. In SyncLinear's lists that is a walk over 50,000 elements: two of them made each letter typed in the
   search box, each menu and each tick 28 ms slower instead of 3 (measured 22 Dec 2026).

   So on a desktop-wide rule, html or body may only carry such a :has() behind something that is not true on every page
   (body.cal-page:has(…), body:not(.prod-page):has(…)), or look one step at a time (:has(> #content > #x)). Rules inside
   a media query for phones cost nothing on a desktop and are left alone.

   Run: node test/css-page-wide-has.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'src', 'index');

// Selectors outside every @media, with the line they start on. Comments go first; line numbers stay.
function wideSelectors(css) {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' '));
    const out = [], blocks = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '{') {
            const head = text.slice(start, i).trim();
            blocks.push(head);
            if (!blocks.some(b => /^@media/.test(b)) && head && head[0] !== '@') {
                out.push({ head, line: text.slice(0, i - (text.slice(start, i).trimStart().length) + 1).split('\n').length });
            }
            start = i + 1;
        } else if (ch === '}') { blocks.pop(); start = i + 1; }
        else if (ch === ';') start = i + 1;
    }
    return out;
}
const pageWide = head => /(^|[\s,(])(html|body|:root):has\((?!\s*>)/.test(head);

assert.strictEqual(pageWide('body:has(#msgPage) .main'), true, 'the shape that was slow is recognised');
assert.strictEqual(pageWide('html.a, body:has(:is(#x.open, #y))'), true, 'also as the second selector');
for (const fine of ['body.cal-page:has(#x)', 'body:not(.prod-page):has(#x)', 'body:has(> #x)', '.main:has(> #content > #msgPage)']) {
    assert.strictEqual(pageWide(fine), false, fine + ' is fine');
}
assert.deepStrictEqual(wideSelectors('/* a */\n@media (max-width: 5px) { body:has(#x) { a: b } }\nbody:has(#y) { a: b; }').map(s => s.head), ['body:has(#y)']);

const found = [];
let read = 0;
for (const name of fs.readdirSync(dir).filter(n => /\.css\.part$/.test(n))) {
    read += 1;
    for (const { head, line } of wideSelectors(fs.readFileSync(path.join(dir, name), 'utf8'))) {
        if (pageWide(head)) found.push(name + ':' + line + '  ' + head.replace(/\s+/g, ' ').slice(0, 160));
    }
}
assert(read >= 2, 'the style fragments were read');
assert.deepStrictEqual(found, [], 'style rules the browser looks up over the whole page after every change:\n' + found.join('\n'));
console.log('css-page-wide-has: all checks passed');
