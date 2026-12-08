'use strict';
/*
 * Workload drag handlers must survive a text node as the event target.
 * Dragging selected text (a designer selecting a client name) fires dragstart/dragover
 * with a Text node, which has no closest(): "TypeError: not a function" on the Workload page.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'index', '080-workload-render.js.part'), 'utf8');
const start = src.indexOf("root.addEventListener('dragstart'");
const end = src.indexOf("root.addEventListener('dragend'");
assert.ok(start > 0 && end > start, 'workload drag handlers found');
const block = src.slice(start, end);
assert.equal(/\be\.target\.closest\(/.test(block), false, 'drag handlers never call e.target.closest directly');
assert.ok(/wlDragEl\(e\.target\)\.closest\(/.test(block), 'drag handlers go through wlDragEl');

const m = src.match(/const wlDragEl = [^\n]+/);
assert.ok(m, 'wlDragEl helper exists');
// eslint-disable-next-line no-new-func
const wlDragEl = new Function('document', m[0] + '\nreturn wlDragEl;')({ body: { tag: 'body' } });
const el = { nodeType: 1, closest() {} };
assert.equal(wlDragEl(el), el, 'element passes through');
assert.equal(wlDragEl({ nodeType: 3, parentElement: el }), el, 'text node resolves to its parent element');
assert.equal(wlDragEl({ nodeType: 3, parentElement: null }).tag, 'body', 'orphan text node falls back to body');
assert.equal(wlDragEl(null).tag, 'body', 'null falls back to body');
console.log('workload drag text-target checks passed');
