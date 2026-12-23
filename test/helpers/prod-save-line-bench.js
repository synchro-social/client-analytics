'use strict';
/*
 * SYNCLINEAR'S SAVES ON A BENCH. The shipped code (src/index/235 whole, and what 230 and 220 give it) runs in a sandbox
 * against three stand-ins: a clock that the test moves, a browser storage that several pages share, and the
 * `production-write` function. The last one keeps the rules that the save line depends on, read from
 * supabase/functions/production-write/index.ts:
 *
 *   - a save names the time stamp of the row it counts from, and a status also the old status; anything else is refused
 *     with 409 `write_conflict` and the row (or the batch, with the link or the text) as it is now;
 *   - the same request id with the same content is answered again and not done twice, with other content it is refused;
 *     a batch has no such memory;
 *   - every save gives the row a new time stamp, in microseconds.
 *
 *   const { world } = require('./helpers/prod-save-line-bench');
 *   const w = world({ rows: [{ id: 'd1', status: 'todo' }] });
 *   const page = w.page();
 *   page.pick('status', ['d1'], 'approved');
 *   page.rename('d1'); page.type('A new name'); page.enter();
 *   await w.pass(2000);
 *
 * With page({ editor: true }) the description editor's own code runs on top of it (src/index/240 and 230, without its DOM
 * half), with the browser's draft store: page.live._prodBeginDescriptionEdit(id), page.live._prodSaveDescription(null, id).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunction } = require('./extract-function');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', '..', 'index.html'), 'utf8');
const lift = name => (INDEX.includes('async function ' + name + '(') ? 'async ' : '') + extractFunction(INDEX, name);
// Everything from `from` up to and including the function `last`.
function through(from, last) {
  const start = INDEX.indexOf(from);
  const body = lift(last);
  const end = INDEX.indexOf(body, start);
  if (start < 0 || end < 0) throw new Error('not found: ' + from + ' ... ' + last);
  return INDEX.slice(start, end + body.length);
}
const TITLE_RULE = /\/\/ SYNC_TITLE_RULE BEGIN\n([\s\S]*?)\/\/ SYNC_TITLE_RULE END/.exec(INDEX)[1];
const { renameTitle } = vm.runInNewContext(TITLE_RULE + '\nSYNC_TITLE_RULE;');   // held to the server's copy by title-name-rule-drift.js
const SAVES = [
  TITLE_RULE,
  /const PROD_STATUS_FROM_ARTIFACT = \{[\s\S]*?\n\s*\};/.exec(INDEX)[0],
  lift('_prodWriteRequestId'),
  lift('_prodAdoptRow'),
  lift('_prodApplyGatewayRow'),
  through('const _prodRowTurns = new Map();', '_prodGatewayWrite'),
  lift('_prodRunPickerWrite'),
  through("const PROD_SAVES_KEY = 'syncview_prod_save_outbox_v1:';", '_prodReceiptsPurge'),
  through('let _prodTitleEdit = null;', '_prodTitleEditStart')
].join('\n');

const EDITOR = [
  through("const SV_DRAFT_PREFIX = 'sv_draft_v1:';", '_svDraftClearIf'),
  through("const PROD_DESC_CHANGED = '", '_prodDescriptionDrawn'),
  /const PROD_DESCRIPTION_IMAGE_PLACEHOLDER_RE = .*/.exec(INDEX)[0],
  /const PROD_DESC_RICH_PLACEHOLDER_RE = .*/.exec(INDEX)[0],
  ...['_prodDescriptionState', '_prodDescriptionText', '_prodDescriptionReread', '_prodDescriptionOperation', '_prodIssueScopeSignature',
    '_prodWriteTeam', '_prodNextDescriptionRequestToken', '_prodNextBatchDescriptionToken', '_prodSyncBatchDescriptionRow',
    '_prodBeginDescriptionEdit', '_prodCancelDescriptionEdit', '_prodDescStripPlaceholders', '_prodDescriptionTrouble', '_prodSaveDescription', '_prodDescriptionSaved', '_prodDescriptionRefused'].map(lift)
].join('\n');

const HELD_IN = { status: 'status', assignee: 'assignee_id', due: 'due_date', title: 'title', attachment: 'file_url', description: 'brief' };
const SENT_AS = { title: 'name', brief: 'description' };

function createClock(start) {
  let now = Date.parse(start);
  let count = 0;
  const timers = new Map();
  // Every promise that can go on has gone on when an immediate runs.
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {
    now: () => now,
    set: (run, ms, owner) => { timers.set(++count, { at: now + (Number(ms) || 0), run, owner, id: count }); return count; },
    clear: id => timers.delete(id),
    forget: owner => timers.forEach((timer, id) => { if (timer.owner === owner) timers.delete(id); }),
    async pass(ms) {
      const until = now + ms;
      await settle();
      for (;;) {
        const [next] = [...timers.values()].filter(timer => timer.at <= until).sort((a, b) => a.at - b.at || a.id - b.id);
        if (!next) break;
        timers.delete(next.id);
        now = Math.max(now, next.at);
        next.run();
        await settle();
      }
      now = until;
    }
  };
}

function createServer(clock, rows, batches) {
  const done = new Map();   // request id -> what it asked for
  let stamps = 0;
  const stamp = () => new Date(clock.now()).toISOString().slice(0, -1) + String(++stamps).padStart(3, '0') + '+00:00';
  const byId = (list, given) => new Map(list.map(one => [one.id, Object.assign({ updated_at: stamp() }, given, one)]));
  const server = {
    rows: byId(rows, { client_slug: 'client-a', status: 'todo', assignee_id: null, due_date: null, file_url: null, brief: null }),
    batches: byId(batches, { client_slug: 'client-a', links: {}, description: null }),
    log: [],     // every request that left a page: { at, body, keepalive }
    plan: [],    // what happens to the next ones: { drop }, { lose } (done, but the answer never arrives), { hang }, { status, error }
    delay: 1000,
    next(...what) { server.plan.push(...what); },
    // Somebody else's change.
    change(id, patch) { server.rows.set(id, Object.assign({}, server.rows.get(id), patch, { updated_at: stamp() })); },
    changeBatch(id, patch) { server.batches.set(id, Object.assign({}, server.batches.get(id), patch, { updated_at: stamp() })); },
    answer(body) {
      if (body.entity === 'batch') return server.answerBatch(body);
      const row = server.rows.get(body.id);
      const field = HELD_IN[body.operation];
      const value = body[SENT_AS[field] || field];
      // Links and texts are only named to somebody who changes them.
      const shown = () => {
        const { file_url: file, brief, ...open } = server.rows.get(body.id);
        return body.operation === 'attachment' ? Object.assign(open, { file_url: file }) : body.operation === 'description' ? Object.assign(open, { brief }) : open;
      };
      const asked = JSON.stringify([body.operation, body.id, value, body.operation === 'status' && body.source_edited_at]);
      if (done.has(body.request_id)) {
        return done.get(body.request_id) === asked ? [200, { ok: true, native_committed: true, row: shown() }] : [409, { ok: false, error: 'idempotency_conflict' }];
      }
      if (body.expected_updated_at !== row.updated_at || (body.operation === 'status' && body.expected_status !== row.status)) {
        return [409, { ok: false, error: 'write_conflict', row: shown() }];
      }
      done.set(body.request_id, asked);
      const saved = Object.assign({}, row, { [field]: (field === 'title' ? renameTitle(row.title, value).title : value) || null, updated_at: stamp() });
      if (body.operation === 'status') saved.status_at = body.source_edited_at;
      server.rows.set(body.id, saved);
      return [200, { ok: true, native_committed: true, row: shown() }];
    },
    answerBatch(body) {
      const batch = server.batches.get(body.id);
      const link = body.operation === 'batch_asset';
      const shown = () => {
        const { links, description, ...open } = server.batches.get(body.id);
        return Object.assign({ batch: open }, link ? { slot: body.slot, url: links[body.slot] || null } : { description });
      };
      if (body.expected_updated_at !== batch.updated_at) return [409, Object.assign({ ok: false, error: 'write_conflict' }, shown())];
      server.batches.set(body.id, Object.assign({}, batch, { updated_at: stamp() },
        link ? { links: Object.assign({}, batch.links, { [body.slot]: body.url || null }) } : { description: body.description }));
      return [200, Object.assign({ ok: true, native_committed: true }, shown())];
    }
  };
  return server;
}

function createStorage() {
  const state = { full: false };
  const box = Object.create({
    getItem(key) { return Object.prototype.hasOwnProperty.call(this, key) ? this[key] : null; },
    setItem(key, value) { if (state.full) throw new Error('QuotaExceededError'); this[key] = String(value); },
    removeItem(key) { delete this[key]; }
  });
  return { box, state };
}

/* rows, batches: what the server holds. Returns { server, storage, clock, pass(ms), page(options) }. */
function world({ rows = [], batches = [], start = '2026-12-21T12:00:00Z' } = {}) {
  const clock = createClock(start);
  const server = createServer(clock, rows, batches);
  const storage = createStorage();
  const pages = [];

  /* A SyncLinear page. owner: who is signed in. stubs: other stand-ins for what the save line and the menus call. The
     page has read the server's rows just now, unless `held` gives it a list of its own. */
  function page({ owner = 'staff:one', held = null, editor = false, stubs = {} } = {}) {
    const listeners = {};
    // The page may read a batch's description with the list; links and an issue's own description come from the gateway.
    const copy = map => [...map.values()].map(one => { const { links, file_url: file, brief, ...rest } = one; return Object.assign({}, rest); });
    const self = {
      owner, closed: false, online: true, inView: true, editors: {}, toasts: [], recorded: [], renders: 0, linkCalls: [], textCalls: [], noFile: [], pokes: 0, trial: [],
      state: {
        deliverables: held || copy(server.rows), batches: copy(server.batches), adapter: {}, writes: new Map(), events: new Map(),
        fromCache: false, catchUpSince: '', view: 'detail', descriptions: new Map(), descriptionRequestTokens: new Map(), batchDescriptionTokens: new Map()
      },
      fire: (type, event) => (listeners[type] || []).forEach(listener => listener(Object.assign({ preventDefault() {}, stopPropagation() {} }, event)))
    };
    const shown = id => self.live._prodSavesOver(self.state.deliverables).find(row => row.id === id) || null;
    const issue = id => {
      // The parent that is only a batch. With two teams there are two of them, and the second one's id has more to it.
      const batch = self.state.batches.find(one => String(id).split('::')[0] === one.id);
      if (batch) {
        return {
          id, title: batch.title || id, team: String(id).split('::')[1] || 'video', authorityProject: batch.client_slug, project: batch.client_slug,
          batchId: batch.id, updatedRaw: batch.updated_at, syntheticBatchParent: true, desc: batch.description, descLoaded: true, raw: batch
        };
      }
      const row = shown(id);
      return row && {
        id, title: row.title || id, team: row.team || 'video', status: row.status, sourceStatus: row.status, assignee: row.assignee_id || '',
        dueRaw: row.due_date || '', updatedRaw: row.updated_at, authorityProject: row.client_slug, project: row.client_slug, batchId: row.batch_id || '', raw: row
      };
    };
    const answer = (url, init) => new Promise((resolve, reject) => {
      if (!self.online) { reject(new TypeError('Failed to fetch')); return; }
      const body = JSON.parse(init.body);
      server.log.push({ at: clock.now(), body, keepalive: init.keepalive === true });
      const what = server.plan.shift() || {};
      if (init.signal) init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      if (what.hang) return;
      clock.set(() => {
        const [status, json] = what.drop ? [] : what.status ? [what.status, Object.assign({ ok: false, error: what.error || 'write_failed' }, what.body)] : server.answer(body);
        if (self.closed) return;
        if (what.drop || what.lose) reject(new TypeError('Failed to fetch'));
        else resolve({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(json)) });
      }, what.delay || server.delay, server);
    });
    const listen = (type, listener) => { (listeners[type] = listeners[type] || []).push(listener); };
    const window = { addEventListener: listen, localStorage: storage.box };
    self.live = vm.createContext(Object.assign({
      window, console, AbortController, URL,
      crypto: { randomUUID: () => 'id-' + (++world.ids) },
      Date: class extends Date { constructor(...at) { super(...(at.length ? at : [clock.now()])); } static now() { return clock.now(); } },
      setTimeout: (run, ms) => clock.set(run, ms, self),
      clearTimeout: clock.clear,
      localStorage: storage.box,
      navigator: { get onLine() { return self.online; } },
      document: { hidden: false, addEventListener: listen, getElementById: id => (id === 'prodRoot' && self.inView ? {} : null), querySelector: () => null },
      fetch: answer,
      PROD_WRITE_EF_URL: 'https://gateway.test/production-write', CAL_SUPABASE_ANON_KEY: 'page-key', _syncviewEfHeaders: headers => headers,
      svArea: () => new Promise(() => {}), svAreaApi: () => null,
      showToast: text => self.toasts.push(text), _prodToast: text => self.toasts.push(text),
      _syncviewOpenStaffIdentity: () => { self.signInOpened = true; },
      _syncviewStaffIdentityForHeaders: () => self.owner, _syncviewStaffIdentitySignature: identity => String(identity),
      _writeUiPrincipalKey: () => self.owner,
      _writeUiRecordFailure: (surface, kind, error) => self.recorded.push(kind + ':' + error.code),
      _calEsc: String, _calEscAttr: String, _isClientLink: false, _renamePropPoke: () => { self.pokes++; },
      _prodState: self.state, _prodIssue: issue, _prodBatch: id => self.state.batches.find(one => one.id === id) || null, _prodEditors: () => self.editors, _prodOpenRowId: () => self.openId || '',
      _prodPostRows: of => self.state.deliverables.filter(row => row.id === of.id || (of.batchId && row.batch_id === of.batchId)),
      _prodStatusLabel: status => status, _prodListsFollow: () => {}, _prodKeepWatermark: () => {}, _prodRefreshAuthority: () => {},
      _prodRender: () => { self.renders++; },
      _prodWriteErrorText: error => 'refused: ' + error.code,
      _prodLinkSaved: item => self.linkCalls.push(['saved', Object.assign({}, item)]),
      _prodLinkRefused: (item, why) => self.linkCalls.push(['refused', Object.assign({}, item), why]),
      _prodDescriptionSaved: item => self.textCalls.push(['saved', Object.assign({}, item)]),
      _prodDescriptionRefused: (item, why) => self.textCalls.push(['refused', Object.assign({}, item), why]),
      svTrialProdAskCuts: rows => rows,   // asks only about a trial with several open changes (245)
      svTrialProdMoved: (id, status) => self.trial.push('moved ' + id + ' ' + status),
      _prodCanWrite: () => true, _prodWriteGateText: () => 'not yours', _prodWriteTeam: team => team,
      _prodSmmArtifactGate: () => ({ ok: true }), _prodEnsureAssets: () => {}, _prodVideoFileMissing: async () => false,
      _prodOpenNoFilePop: ids => self.noFile.push(ids),
      svLayerRelease: () => {}, _prodDescLayer: () => {}, _prodDescLinkPopHide: () => {}, _prodDescRichRoundTrips: () => true,
      _prodFocusDescriptionControl: () => {}, _prodDescriptionEditorControl: () => 'rich', _prodEnsureDescription: () => {}
    }, stubs));
    vm.runInContext(SAVES + (editor ? EDITOR : '') + '\nthis.saves = _prodSaves;', self.live);
    Object.assign(self, {
      issue, shown,
      pick: (kind, ids, value, options) => self.live._prodRunPickerWrite(kind, ids, value, options),
      // The name box of the open issue, typed in as a person does.
      rename: id => self.live._prodTitleEditStart({ getAttribute: () => id }),
      type: name => self.live._prodTitleEditInput({ value: name }),
      enter: () => self.live._prodTitleEditFinish(true),
      put: (op, id, value, seen, said) => self.live._prodSavesPut(op, issue(id), value, Object.assign({ stamp: issue(id).updatedRaw }, seen), said || 'Saved'),
      // The rows a refresh would read now, the way 250 puts them on the page.
      read: () => { self.state.deliverables = copy(server.rows); self.state.batches = copy(server.batches); self.state.adapter = null; },
      /* The page is closed or left for a refresh. crash: without a word, as when the browser is killed. */
      close({ crash = false } = {}) {
        if (!crash) self.fire('pagehide', {});
        self.closed = true;
        clock.forget(self);
        pages.splice(pages.indexOf(self), 1);
        if (!crash) {
          Object.keys(storage.box).filter(key => /outbox/.test(key)).forEach(key => {
            pages.forEach(other => other.fire('storage', { key, newValue: storage.box.getItem(key) }));
          });
        }
      }
    });
    pages.push(self);
    return self;
  }
  return { server, storage, clock, page, pass: ms => clock.pass(ms) };
}
world.ids = 0;

module.exports = { world, INDEX, lift, through };
