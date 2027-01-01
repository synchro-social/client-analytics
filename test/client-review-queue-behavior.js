'use strict';
/* Behaviour of the client review send queue (src/index/185-client-review-queue.js.part),
   run for real in a sandbox with the page's globals stubbed. Covers the review
   findings on PR 1675: a held Approve never lands on a newer state (including the
   two-device case), every entry has a hard maximum age that survives a reload,
   superseded / early-return paths leave nothing on "Sending...", and the toast is
   taken down even when browser storage is unavailable. Since 22 Dec 2026 also: a
   change request whose part moved on reaches the team as a note, a held answer
   shows as given when the posts load, a page that goes away sends what is left,
   and a caption rewritten on the review page travels with its note and its approval
   as one answer; further changes and comments sent in a hurry reach the team too. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { splitModuleFragment } = require('../scripts/index-modules');
// 185 is an ES module source; the served page strips its import header and export footer.
const src = splitModuleFragment(fs.readFileSync(path.join(root, 'src/index/185-client-review-queue.js.part'))).body.toString('utf8');
const c190 = fs.readFileSync(path.join(root, 'src/index/190-calendar-approval-comments.js.part'), 'utf8');
const c170 = fs.readFileSync(path.join(root, 'src/index/170-calendar-links-status.js.part'), 'utf8');
// Whether the save that just ended failed: the page's own rule (170), not a stub.
const saveFailure = new Function('const _calFailedFields = {}; return ' + c170.match(/function _calSaveFailure\(post, keys\) \{[\s\S]*?\n    \}/)[0])();

let failed = 0;
const t = (ok, msg) => { console.log((ok ? '  ok  ' : '  ❌  ') + msg); if (!ok) failed++; };

function memStorage() {
    const m = {};
    return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
}
function sandbox(opts) {
    const o = Object.assign({ storage: memStorage(), serverRow: null, fetchFails: false, flushError: '', patchFails: '' }, opts || {});
    const log = { mints: 0, toasts: [], hides: 0, notes: [], flushes: 0, fetches: 0, tweaks: 0, patches: [], comments: [], statuses: [],
        reads: 0, found: 0, saves: [], bases: [], dropped: [], toTeam: [], resent: [], events: [] };
    const post = Object.assign({ id: 'p1', caption_status: 'Client Approval', video_status: 'Approved',
        graphic_status: 'Approved', status: 'Client Approval' }, o.post || {});
    const env = {
        _isClientLink: true,
        calState: { client: 'c', posts: o.noPost ? [{ id: 'other' }] : [post] },
        calClientSlug: () => 'c',
        localStorage: o.storage,
        navigator: { onLine: true },
        showToast: (m) => log.toasts.push(m),
        hideToast: () => { log.hides++; },
        showNotify: (a, b) => log.notes.push(a + ' | ' + b),
        _calReviewState: { saving: {}, errors: {}, drafts: {}, draftActionIds: {}, errorActionIds: {}, sendingNotes: {} },
        _calPendingEdits: {},
        _calSaveInFlight: {},
        _calNoteEditBase: (pid, field, value) => log.bases.push([pid, field, value]),
        _calDropUnsent: (pid, field) => log.dropped.push(field),
        _calSaveFailure: saveFailure,
        _calClientCaptionToTeam: (pid, text) => log.toTeam.push(text),
        _calRenderBody: () => {},
        svCarouselFolderOf: p => /\/folders\//.test(p.thumbnail_url || p.asset_url || '') ? 'folder' : '',
        _svDraftRead: () => o.draft || null,
        _calCurrentAuthor: () => 'Client',
        _calCommentsFor: (p, c) => p[c + '_comments'] || [],
        _calSetCommentsFor: (p, c, list) => { p[c + '_comments'] = list; },
        _calMergeCommentLists: (a, b) => a.concat(b.filter(n => !a.some(x => x.id === n.id))),
        _calMsgAudience: c => c.audience || 'client',
        // The comments still on their way (190), as a test puts them there. `closed`: the tab that was sending it is gone.
        _noteOutboxFor: (pid, filter) => (o.outbox || []).map(e => e.closed ? Object.assign({}, e, { state: 'failed', error: 'The page was closed before this was confirmed.' }) : e)
            .filter(e => e.pid === pid && (!filter || filter(e))),
        _noteOutboxGet: id => (o.outbox || []).find(e => e.id === id),
        _noteOutboxSend: id => { log.resent.push(id); },
        window: { dispatchEvent: e => { log.events.push(e.type); } },
        _calStringifyComments: list => JSON.stringify(list),
        _calNextTweakRound: (p, c) => (p && p[c + '_comments'] || []).length + 1,
        _calLinearUrlFor: () => '',
        _calClearStaleApprovals: (p, fields) => { fields.cleared = true; },
        loadCalendarPosts: () => {},
        computeOverallStatus: () => 'overall',
        _writeUiNativeId: (p, c) => p[c + '_deliverable_id'] || '',
        _writeUiRecentAuthority: () => log.reads ? {} : null,
        _writeUiRefreshAuthority: async () => { log.reads++; return {}; },
        _prodResolveCardCrosswalk: async () => { log.found++; return new Set(); },
        _writeUiNativeStatus: st => ({ Approved: 'approved', 'Tweaks Needed': 'tweak' })[st],
        _writeUiTeam: c => c === 'graphic' ? 'graphics' : 'video',
        _writeUiIntentId: (surface, op, parts) => [surface, op].concat(parts).join(':'),
        _writeUiGatewayPost: async intent => { log.statuses.push(intent); return { ok: true }; },
        _calPostLinearComment: async (url, body, author, meta) => {
            log.comments.push({ body, id: meta.comment.id, round: meta.round, tweak: meta.isTweak });
            if (o.commentFails) throw new TypeError(o.commentFails);
        },
        _calUpsertFetch: async (slug, payload) => {
            log.patches.push(payload.post);
            if (o.patchFails) throw new TypeError(o.patchFails);
            return { ok: true, status: 200, json: async () => ({ ok: true, post: payload.post }) };
        },
        _calFlushCardSave: async (pid) => {
            log.flushes++;
            log.saves.push(Object.assign({}, env._calPendingEdits[pid]));
            delete env._calPendingEdits[pid];
            if (o.flushError) post._saveError = o.flushError; else delete post._saveError;
        },
        _writeUiFailureSentence: e => String(e && e.message || e),
        _writeRefusalNewId: () => '0f8fad5b-d9cb-469f-a165-70867728950e',
        _writeRefusalStageAttempt: () => {},
        _calReviewRequestTweak: (pid, comp) => { log.tweaks++; if (o.tweakStarts) env._calReviewState.saving[pid + '|' + comp] = true; },
        CAL_SUPABASE_URL: 'https://example.invalid', CAL_SUPABASE_ANON_KEY: 'k',
        fetch: async () => {
            log.fetches++;
            if (o.fetchFails) throw new TypeError('Failed to fetch');
            if (o.duringRead) await o.duringRead();
            return { ok: true, json: async () => (o.serverRow ? [o.serverRow] : []) };
        },
        _calMintCommentId: () => 'm' + (++log.mints),
        // A retry never fires by itself here; the short wait inside one check does, after whatever happens meanwhile.
        setTimeout: (fn, ms) => { if (ms === 5000) { if (o.meanwhile) o.meanwhile(); fn(); } return 0; }, clearTimeout: () => {},
    };
    const names = Object.keys(env);
    const api = new Function(...names, src + '\nreturn { _calCrqAfterLoad, _calCrqArchivedStop, _calCrqBegin, _calCrqChecked, _calCrqDone, _calCrqEdit, _calCrqFailed, _calCrqKeeps, _calCrqOwn, _calCrqResolve, _calCrqResend, _calCrqSendEdit, _calCrqWordsLanded, _calCrqWarm, _calCrqWords, _crqLeave, _crqMine, _crqRun };')
        (...names.map(n => env[n]));
    return { api, env, log, post, o };
}
const approveData = { edits: { caption_status: 'Approved', status: 'Approved', client_caption_approved_at: 'x' },
    prev: { caption_status: 'Client Approval', status: 'Client Approval' }, serverStatus: { caption: 'Client Approval' } };
const settle = async () => { for (let i = 0; i < 20; i++) await null; };
const DAY = 24 * 60 * 60 * 1000;

(async () => {
    // 1. Two devices: approve held on A, change request made on B, A reconnects.
    {
        const s = sandbox({ serverRow: { caption_status: 'Tweaks Needed' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        t(s.api._calCrqFailed('p1', 'caption', 'Failed to fetch') === true, 'two devices: a connection failure holds the approve on device A');
        await s.api._calCrqResend();
        t(s.log.fetches === 1, 'two devices: the re-send reads the row from the server first');
        t(s.log.flushes === 0, 'two devices: the held approve is NOT sent over the change request made on device B');
        t(s.api._crqMine().length === 0, 'two devices: the held approve is dropped');
        t(s.post.caption_status === 'Tweaks Needed', 'two devices: the screen shows the server state (the change request wins)');
        t(/changed while your approval was waiting/.test(s.log.notes.join()), 'two devices: the client is told plainly it was not saved');
    }
    // 1-2. The same link open in two pages shares one list. The other page settled the answer: this page's part stops waiting.
    for (const [was, landed] of [['In Progress', false], ['Approved', true]]) {
        const storage = memStorage(), a = sandbox({ storage, fetchFails: true }), tag = 'two pages, ' + (landed ? 'sent' : 'refused') + ' by the other: ';
        a.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        a.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        t(a.env._calReviewState.saving['p1|caption'] === true && a.post.caption_status === 'Approved', tag + 'it waits here first');
        storage.setItem('sv-client-review-queue-v1', '{}');
        await a.api._calCrqResend();
        t(a.env._calReviewState.saving['p1|caption'] === true && !a.log.notes.length, tag + 'while the server cannot be asked it keeps waiting');
        a.o.fetchFails = false; a.o.serverRow = { caption_status: was };
        await a.api._calCrqResend();
        t(!a.env._calReviewState.saving['p1|caption'] && a.post.caption_status === was, tag + 'then the part shows what the server holds');
        t(/changed while your approval was waiting/.test(a.log.notes.join()) === !landed && !a.log.flushes, tag + (landed ? 'nothing to tell' : 'and the client is told') + ', nothing is written');
        await a.api._calCrqResend();
        t(a.log.notes.length === (landed ? 0 : 1), tag + 'told once');
    }
    {
        const storage = memStorage(), a = sandbox({ storage, serverRow: { caption_status: 'Tweaks Needed', caption_tweaks: JSON.stringify([{ id: 'a1', body: 'shorter' }]) } });
        a.api._calCrqBegin('request', 'p1', 'caption', { body: 'shorter', actionId: 'a1' });
        a.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        storage.setItem('sv-client-review-queue-v1', '{}');
        await a.api._calCrqResend();
        t(!a.env._calReviewState.saving['p1|caption'] && a.post.caption_status === 'Tweaks Needed' && a.post.caption_comments.length === 1 && !a.log.notes.length,
            'two pages: a change the other page sent is on the part here too, with its words');
    }
    for (const [what, row, meanwhile, told] of [
        ['a change that arrived as a note a moment later', { caption_status: 'Approved' }, o => { o.serverRow = { caption_status: 'Approved', caption_tweaks: JSON.stringify([{ id: 'a1', body: 'shorter' }]) }; }, 0],
        ['a change that never arrived', { caption_status: 'Approved' }, null, 1]]) {
        const storage = memStorage(), a = sandbox({ storage, serverRow: row, meanwhile: meanwhile && (() => meanwhile(a.o)) });
        a.api._calCrqBegin('request', 'p1', 'caption', { body: 'shorter', actionId: 'a1' });
        a.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        storage.setItem('sv-client-review-queue-v1', '{}');
        await a.api._calCrqResend();
        t(a.log.notes.length === told && !a.env._calReviewState.saving['p1|caption'], 'two pages: ' + what + (told ? ' is told' : ' is not called lost'));
    }
    {   // The part was approved, and the team moved it on before this page looked.
        const storage = memStorage(), at = '2026-12-26T01:00:00.000Z', a = sandbox({ storage, serverRow: { caption_status: 'Scheduled', client_caption_approved_at: at } });
        a.api._calCrqBegin('approve', 'p1', 'caption', Object.assign({}, approveData, { edits: Object.assign({}, approveData.edits, { client_caption_approved_at: at }) }));
        a.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        storage.setItem('sv-client-review-queue-v1', '{}');
        await a.api._calCrqResend();
        t(!a.log.notes.length && a.post.caption_status === 'Scheduled', 'two pages: an approval that landed and was scheduled since is not called lost');
    }
    {   // A rewritten caption counts by its words, not by the status alone.
        for (const [words, kept] of [['Mine', true], ['Theirs', false]]) {
            const storage = memStorage(), a = sandbox({ storage, post: { caption: 'Old' }, serverRow: { caption_status: 'In Progress', caption: words } });
            const entry = { kind: 'approve', keepStatus: true, pid: 'p1', comp: 'caption|n1', on: 'caption', note: { id: 'n1' }, edits: { caption: 'Mine' }, prev: { caption: 'Old' }, at: Date.now() };
            a.api._crqRun.held.set('p1|caption|n1', entry);
            a.post.caption = 'Mine';
            await a.api._calCrqResend();
            t(a.post.caption === words && !a.log.notes.length, 'two pages: a rewritten caption ' + (kept ? 'that is on the card stays' : 'that is not on the card is not shown as if it were'));
        }
    }
    {   // Back from another site: the page has no client until its link is checked again.
        const storage = memStorage(), a = sandbox({ storage });
        a.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        a.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        a.env.calState.client = null;
        storage.setItem('sv-client-review-queue-v1', '{}');
        await a.api._calCrqResend();
        t(!a.log.notes.length && !a.log.fetches, 'without a client nothing is settled and nothing is told');
    }
    // 1a. A save the 20 s timeout ended is a connection failure too: held and re-sent after the server row is read, never "refused"
    {
        const s = sandbox({ serverRow: { caption_status: 'Approved', client_caption_approved_at: 'x' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        t(s.api._calCrqFailed('p1', 'caption', 'The server has not answered. Your change is kept; try again.') === true, 'timeout: the save the 20 s timeout ended is held, not refused');
        await s.api._calCrqResend();
        t(s.log.flushes === 0, 'timeout: the server already holds the approval, so the re-send does not save it a second time');
        t(!/refused/.test(s.log.notes.join()), 'timeout: the client is never told SyncView refused it');
    }
    // 1b. The local copy is never trusted: local says waiting, server says moved on.
    {
        const s = sandbox({ serverRow: { caption_status: 'For SMM Approval' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        s.post.caption_status = 'Client Approval';
        await s.api._calCrqResend();
        t(s.log.flushes === 0, 'a re-send is decided by the server row, not the local copy');
    }
    // 1c. "Tweaks Needed" and "Approved" no longer count as still waiting.
    {
        const s = sandbox({ serverRow: { caption_status: 'Tweaks Needed' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', Object.assign({}, approveData, { serverStatus: { caption: 'Client Approval' } }));
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        t(s.log.flushes === 0, 'a server now at Tweaks Needed is a newer state, not "still waiting"');
    }
    // 1d. Unchanged on the server: the approve is re-sent once and confirmed.
    {
        const s = sandbox({ serverRow: { caption_status: 'Client Approval' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        t(s.log.flushes === 1 && s.api._crqMine().length === 0, 'unchanged server status: the approve is re-sent once and cleared');
        t(s.log.toasts[s.log.toasts.length - 1] === 'Approved', 'unchanged server status: the client sees "Approved"');
    }
    // 1e. The first send landed and only its answer was lost: no second write.
    {
        const s = sandbox({ serverRow: { caption_status: 'Approved', client_caption_approved_at: 'x' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        t(s.log.flushes === 0 && !s.log.patches.length && s.api._crqMine().length === 0, 'already approved on the server: confirmed without a second write');
    }
    // 1e2. The page was closed between the status and the card: only the sign-off time is added.
    {
        const s = sandbox({ serverRow: { caption_status: 'Approved' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        t(JSON.stringify(s.log.patches) === JSON.stringify([{ id: 'p1', client_caption_approved_at: 'x' }]) && !s.log.flushes && !s.api._crqMine().length,
            'approved on the server without its sign-off time: that one field is added, nothing else is written');
        const off = sandbox({ serverRow: { caption_status: 'Approved' }, patchFails: 'Failed to fetch' });
        off.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        off.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await off.api._calCrqResend();
        t(off.api._crqMine().length === 1, 'the connection drops on the sign-off time: the answer stays held');
        const stamped = async was => {
            const a = sandbox({ serverRow: { caption_status: 'Approved', client_caption_approved_at: was } });
            a.api._calCrqBegin('approve', 'p1', 'caption', Object.assign({}, approveData, { edits: Object.assign({}, approveData.edits, { client_caption_approved_at: '2026-12-22T10:00:00.000Z' }) }));
            a.api._crqRun.inflight.clear();
            await a.api._calCrqResend();
            return a.log.patches.map(p => p.client_caption_approved_at).join();
        };
        const older = sandbox({ serverRow: { caption_status: 'Client Approval' }, flushError: 'Not saved yet: Video Approved.' });
        older.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        older.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await older.api._calCrqResend();
        t(older.log.flushes === 1 && !older.api._crqMine().length && !older.log.notes.length && older.post.caption_status === 'Approved',
            'an older refused change still marked on the card does not make this answer, which is saved, read as refused');
        t(await stamped('2026-12-01T10:00:00.000Z') === '2026-12-22T10:00:00.000Z' && await stamped('2026-12-22T10:00:05.000Z') === '',
            'the sign-off time of an earlier round is replaced, a later one is kept');
    }
    // 1f. Still offline: the server read fails, the approve stays held.
    {
        const s = sandbox({ fetchFails: true });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        t(s.log.flushes === 0 && s.api._crqMine().length === 1, 'server unreachable: the approve stays held, nothing written');
    }
    // 1f2. The same status, but not what the person saw: a new round, or other words. Never approved unseen.
    for (const [what, seen, row] of [
        ['sent back for a second round', { caption_status_at: '2026-12-01T10:00:00Z' }, { caption_status_at: '2026-12-03T10:00:00+00:00' }],
        ['a new caption', { caption: 'old words' }, { caption: 'new words' }]
    ]) {
        const s = sandbox({ post: seen, serverRow: Object.assign({ caption_status: 'Client Approval' }, row) });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        t(s.log.flushes === 0 && /changed while your approval was waiting/.test(s.log.notes.join()), 'approve held over ' + what + ': not sent, the client is told');
    }
    {
        const s = sandbox({ post: { caption: 'same', caption_status_at: '2026-12-01T10:00:00Z' },
            serverRow: { caption_status: 'Client Approval', caption: 'same', caption_status_at: '2026-12-01T10:00:00+00:00' } });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        s.o.draft = { text: 'their own new words', meta: {} };
        await s.api._calCrqResend();
        t(s.log.fetches === 0 && s.api._crqMine().length === 1, 'the client\'s own caption is still on its way: the approval waits for it');
        s.o.draft = null;
        await s.api._calCrqResend();
        t(s.log.flushes === 1, 'the same time written another way is the same round: the approval goes');
    }
    // 1g. Key clash: a whole-post approve is replaced by a later per-part change request.
    {
        const s = sandbox();
        s.api._calCrqBegin('approve', 'p1', 'all', { edits: { caption_status: 'Approved' }, serverStatus: { video: 'x', graphic: 'x', caption: 'x' } });
        s.api._calCrqFailed('p1', 'all', 'Failed to fetch');
        s.api._calCrqBegin('request', 'p1', 'caption', { body: 'please change', actionId: 'a1' });
        const kinds = s.api._crqMine().map(e => e.kind + ':' + e.comp).join(',');
        t(kinds === 'request:caption', 'a later change request on a part removes the held whole-post approve (' + kinds + ')');
    }
    // 2. Hard maximum age from the click, surviving a reload (a fresh page on the same storage).
    {
        const storage = memStorage();
        const a = sandbox({ storage, serverRow: { caption_status: 'Client Approval' } });
        a.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        const all = JSON.parse(storage.getItem('sv-client-review-queue-v1'));
        Object.values(all).forEach(e => { e.at = Date.now() - 6 * DAY; });
        storage.setItem('sv-client-review-queue-v1', JSON.stringify(all));
        const back = sandbox({ storage: Object.assign(memStorage(), { getItem: k => storage.getItem(k) }), serverRow: { caption_status: 'Client Approval' } });
        await back.api._calCrqResend();
        t(back.log.flushes === 1, 'six days later: the held approval still goes out by itself');
        Object.values(all).forEach(e => { e.at = Date.now() - 8 * DAY; });
        storage.setItem('sv-client-review-queue-v1', JSON.stringify(all));
        const b = sandbox({ storage, serverRow: { caption_status: 'Client Approval' } });   // the reload
        await b.api._calCrqResend();
        t(b.log.flushes === 0 && b.log.fetches === 0, 'max age: an entry older than a week is not re-sent after a reload');
        t(b.api._crqMine().length === 0, 'max age: the expired entry is dropped');
        t(/was not saved/.test(b.log.notes.join()), 'max age: the client is told plainly it was not saved');
        const c = sandbox({ storage });
        c.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        const all2 = JSON.parse(storage.getItem('sv-client-review-queue-v1'));
        Object.values(all2).forEach(e => { e.at = Date.now() - 8 * DAY; });
        storage.setItem('sv-client-review-queue-v1', JSON.stringify(all2));
        t(c.api._calCrqFailed('p1', 'caption', 'Failed to fetch') === false, 'max age: a connection failure past the age is final, not held');
    }
    // 3. Superseded / early returns leave nothing behind.
    {
        const s = sandbox();
        s.api._calCrqBegin('request', 'p1', 'caption', { body: 'x', actionId: 'a1' });
        s.api._calCrqResolve('p1', 'caption');
        t(s.api._crqMine().length === 0 && !s.api._crqRun.inflight.size, 'superseded: the entry and its in-flight mark are cleared');
        t(s.log.hides >= 1, 'superseded: "Sending..." is taken down');
        t((c190.match(/_calCrqResolve\(pid, comp\)/g) || []).length >= 2, 'both superseded returns in the change-request handler resolve the queue');
    }
    // 3b. A held change request always reaches the team.
    const held = async (opts, data) => {
        const s = sandbox(Object.assign({ tweakStarts: true }, opts));
        s.api._calCrqBegin('request', 'p1', 'caption', Object.assign({ body: ' please change ', actionId: 'a1' }, data));
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await s.api._calCrqResend();
        return s;
    };
    const AT = '2026-12-01T10:00:00Z', words = s => s.log.patches.length === 1 && JSON.parse(s.log.patches[0].caption_tweaks);
    for (const [what, row] of [['still waiting for the client', { caption_status: 'Client Approval', caption_status_at: AT }],
        ['already at Tweaks Needed', { caption_status: 'Tweaks Needed', caption_status_at: '2026-12-02T10:00:00Z' }]]) {
        const s = await held({ post: { caption_status_at: AT }, serverRow: row });
        t(s.log.tweaks === 1 && !s.log.patches.length && s.env._calReviewState.draftActionIds['p1|caption'] === 'a1', 'part ' + what + ': the request is sent again as it was, under its own id');
        t(s.post.caption_status === row.caption_status, 'part ' + what + ': the page starts from the status the server holds');
    }
    for (const [what, row] of [['moved on', { caption_status: 'Approved', caption_status_at: '2026-12-02T10:00:00Z' }],
        ['back with the client for another round', { caption_status: 'Client Approval', caption_status_at: '2026-12-02T10:00:00Z' }]]) {
        const s = await held({ post: { caption_status_at: AT }, serverRow: row });
        const note = words(s)[0];
        t(s.log.tweaks === 0 && note.id === 'a1' && note.body === 'please change' && note.is_tweak === true && note.audience === 'client' && note.role === 'client',
            'part ' + what + ': the words go on the card as the client\'s note');
        t(JSON.stringify(Object.keys(s.log.patches[0])) === '["id","caption_tweaks"]' && !s.log.statuses.length, 'part ' + what + ': nothing but the words is written, the status stays');
        t(s.log.comments.length === 1 && s.log.comments[0].id === 'a1' && s.log.comments[0].tweak === true, 'part ' + what + ': the work item gets the same note');
        t(!s.api._crqMine().length && /reached your team as a note/.test(s.log.notes.join()) && s.env._calReviewState.saving['p1|caption'] === false, 'part ' + what + ': the client is told, nothing is left waiting');
    }
    {
        const s = await held({ post: { caption_status_at: AT }, serverRow: { caption_status: 'Approved', caption_tweaks: JSON.stringify([{ id: 'a1', body: 'please change' }]) } });
        t(!s.api._crqMine().length && !s.log.notes.length, 'moved on, and the words had already arrived: settled without a message');
        const off = await held({ serverRow: { caption_status: 'Approved' }, patchFails: 'Failed to fetch' });
        t(off.api._crqMine().length === 1 && !off.log.notes.length, 'the connection drops on the note: the request stays held');
        const down = await held({ fetchFails: true });
        t(down.log.tweaks === 0 && down.api._crqMine().length === 1, 'server unreachable: the request stays held, nothing is sent blind');
        const gone = await held({ serverRow: null });
        t(!gone.api._crqMine().length && /no longer on your calendar.*please change/.test(gone.log.notes.join()), 'the post is gone: the client is told and gets the words back');
        const off2 = await held({ noPost: true, serverRow: { status: 'Archived', caption_status: 'Client Approval' } });
        t(!off2.api._crqMine().length && !off2.log.patches.length && /no longer on your calendar/.test(off2.log.notes.join()), 'the post was archived: nothing is written on it, the client is told');
    }
    // Archived while it waited, with the post still on this page: sending it would put the post back (31 Dec 2026).
    {
        const archived = { status: 'Archived', caption_status: 'Client Approval' };
        const change = sandbox({ tweakStarts: true, serverRow: archived });
        change.api._calCrqBegin('request', 'p1', 'caption', { body: ' please change ', actionId: 'a1' });
        change.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await change.api._calCrqResend();
        t(!change.api._crqMine().length && !change.log.tweaks && !change.log.patches.length && !change.log.flushes && /no longer on your calendar.*please change/.test(change.log.notes.join()),
            'archived while a change request waited: nothing is written, the client keeps the words');
        const ok = sandbox({ serverRow: archived });
        ok.api._calCrqBegin('approve', 'p1', 'caption', { edits: { caption_status: 'Approved', status: 'Approved' }, serverStatus: { caption: 'Client Approval' } });
        ok.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await ok.api._calCrqResend();
        t(!ok.api._crqMine().length && !ok.log.flushes && !ok.log.patches.length && /no longer on your calendar.*approval was waiting/.test(ok.log.notes.join()),
            'archived while an approval waited: nothing is written, the client is told');
    }
    // Archived while the page still showed it, and the client presses then: asked just before the save (170, 190).
    {
        const now = sandbox({ serverRow: { status: 'Archived', caption_status: 'Client Approval' } });
        now.api._calCrqBegin('approve', 'p1', 'caption', { edits: { caption_status: 'Approved', status: 'Approved' }, serverStatus: { caption: 'Client Approval' } });
        t(await now.api._calCrqArchivedStop('p1') === true && !now.api._crqMine().length && /no longer on your calendar/.test(now.log.notes.join()),
            'pressed on a post archived meanwhile: the save is stopped and the client is told');
        const live = sandbox({ serverRow: { status: 'Client Approval', caption_status: 'Client Approval' } });
        live.api._calCrqBegin('approve', 'p1', 'caption', { edits: { caption_status: 'Approved' }, serverStatus: { caption: 'Client Approval' } });
        t(await live.api._calCrqArchivedStop('p1') === false && live.api._crqMine().length === 1, 'a post still on the calendar is saved as before');
        const deaf = sandbox({ fetchFails: true });
        deaf.api._calCrqBegin('approve', 'p1', 'caption', { edits: { caption_status: 'Approved' }, serverStatus: { caption: 'Client Approval' } });
        t(await deaf.api._calCrqArchivedStop('p1') === false && deaf.api._crqMine().length === 1, 'server unreachable: the save goes on and the answer stays held');
        const read = f => require('fs').readFileSync(require('path').join(__dirname, '..', 'src/index', f), 'utf8');
        t(/_isClientLink && !isBlank && !_calPageGoing && _calCrqQueued\(pid\) && await _calCrqArchivedStop\(pid, edits\)/.test(read('170-calendar-links-status.js.part'))
            && /_calCrqGuardRequest\(surface, pid, comp, callback\)/.test(read('140-calendar-legacy-outbox.js.part')), 'the card save and the change request both ask first');
    }
    // 3c. The team moves the part in the same second: the refused request's words still go on it.
    {
        const s = sandbox({ serverRow: { caption_status: 'For SMM Approval' } });
        s.api._calCrqBegin('request', 'p1', 'caption', { body: 'please change', actionId: 'a1' });
        s.env._calReviewState.errors['p1|caption'] = 'forbidden (code: forbidden)';
        s.api._calCrqFailed('p1', 'caption', 'forbidden (code: forbidden)');
        await settle(); await settle();
        t(words(s) && words(s)[0].id === 'a1' && s.env._calReviewState.errors['p1|caption'] === '', 'refused because the part moved on: the words are added as a note and the error goes');
        const still = sandbox({ serverRow: { caption_status: 'Client Approval' } });
        still.api._calCrqBegin('request', 'p1', 'caption', { body: 'please change', actionId: 'a1' });
        still.env._calReviewState.errors['p1|caption'] = 'forbidden (code: forbidden)';
        still.api._calCrqFailed('p1', 'caption', 'forbidden (code: forbidden)');
        await settle(); await settle();
        t(!still.log.patches.length && still.env._calReviewState.errors['p1|caption'] !== '', 'refused while the part still waits: the error stays, with Try again');
    }
    // 3c2. Refused while the client looks at another post (it had waited for a connection, or the answer was slow): a message
    // with the post's name, never only on a part nobody looks at. With the post open its part says it, and nothing else.
    {
        const refusedAt = async (shown, press, o) => {
            const s = sandbox(Object.assign({ serverRow: { caption_status: 'Client Approval' }, flushError: 'forbidden (code: forbidden)' }, o));
            s.post.name = 'Cookies';
            s.env.window.svReviewShows = id => id === shown;
            Object.assign(globalThis, { svRsStageOn: () => true, svRsClientPolishOn: () => true });      // the Review tab is open
            try { await press(s); await settle(); } finally { delete globalThis.svRsStageOn; delete globalThis.svRsClientPolishOn; }
            return s;
        };
        const approve = s => s.api._calCrqBegin('approve', 'p1', 'caption', { edits: { caption_status: 'Approved' }, prev: { caption_status: 'Client Approval' }, serverStatus: { caption: 'Client Approval' } });
        const held = async s => { approve(s); s.api._calCrqFailed('p1', 'caption', 'Failed to fetch'); await s.api._calCrqResend(); };
        const direct = s => { approve(s); s.api._calCrqFailed('p1', 'caption', 'forbidden (code: forbidden)'); };
        for (const [name, press] of [['held approval refused later', held], ['slow approval refused', direct]]) {
            const away = await refusedAt('p2', press), here = await refusedAt('p1', press);
            t(!away.api._crqMine().length && away.log.notes.length === 1 && /^Your approval for "Cookies" was not saved \|.*approve it again/.test(away.log.notes[0]), name + ', another post open: told by name (' + away.log.notes[0] + ')');
            t(!here.api._crqMine().length && !here.log.notes.length, name + ', that post open: its part says it, no message on top');
        }
        const ask = s => { s.api._calCrqBegin('request', 'p1', 'caption', { body: 'please change', actionId: 'a1' }); s.api._calCrqFailed('p1', 'caption', 'forbidden (code: forbidden)'); };
        const words = await refusedAt('p2', async s => { ask(s); await settle(); }, { patchFails: 'forbidden' });
        t(words.log.notes.length === 1 && /^Your change request for "Cookies" was not saved \|.*You wrote: "please change"$/.test(words.log.notes[0]), 'refused change, another post open: told by name, with the words (' + words.log.notes.join(' / ') + ')');
        // A rewritten caption: the words go to the team as a note, and that says so by itself.
        const caption = await refusedAt('p2', async s => {
            s.post.caption = 'new words';
            s.api._calCrqEdit('p1', { note: { id: 'n1', body: 'note' }, was: 'old words' });
            approve(s); s.api._calCrqFailed('p1', 'caption', 'Failed to fetch'); await s.api._calCrqResend();
        }, { serverRow: { caption_status: 'Client Approval', caption: 'old words' } });
        t(!caption.log.notes.length && caption.log.toTeam.join() === 'new words', 'refused caption, another post open: its words go to the team, and no message says they did not (' + caption.log.notes.join(' / ') + ' | ' + caption.log.toTeam.join() + ')');
        // Saved, and a newer status put on the part since: not told as lost.
        const newer = await refusedAt('p2', s => { s.api._calCrqBegin('request', 'p1', 'caption', { body: 'x', actionId: 'a2' }); s.api._calCrqFailed('p1', 'caption', 'This request was saved, but a newer status was applied. Review the latest status before retrying.'); }, { patchFails: 'forbidden' });
        t(!newer.log.notes.some(n => /was not saved/.test(n)), 'a change that was saved is not called unsaved');
    }
    // The new phone interface gets a refused answer in writing, words and all (470), also after a close: no dialog.
    {
        const p = sandbox({ serverRow: { caption_status: 'Client Approval' }, flushError: 'forbidden (code: forbidden)' }), told = [];
        Object.assign(p.env.window, { svPhoneNew: () => true, svpTell: kind => { told.push(kind); } });
        p.api._calCrqBegin('request', 'p1', 'caption', { body: 'please change', actionId: 'a1' });
        p.api._calCrqFailed('p1', 'caption', 'forbidden (code: forbidden)');
        const kept = JSON.parse(p.o.storage.getItem('sv-client-review-refused-v1') || '[]');
        t(told[0] === 'unsent' && kept.length === 1 && kept[0].body === 'please change' && kept[0].actionId === 'a1' && kept[0].client === 'c', 'new phone interface: a refused request is written down with its words');
    }
    // 3d. Two tabs: an approval in one replaces a change request the other still holds. The words are not lost.
    {
        const s = sandbox({ serverRow: { caption_status: 'Client Approval' } });
        s.api._calCrqBegin('request', 'p1', 'caption', { body: 'please change', actionId: 'a1' });
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqDone('p1', 'caption');
        await s.api._calCrqResend();
        t(words(s) && words(s)[0].id === 'a1' && !s.api._crqMine().length, 'a request replaced by an approval: its words still go to the team');
    }
    // 3e. The next visit: what waits shows as given before anything is sent, unless the part moved on.
    {
        const storage = memStorage();
        const a = sandbox({ storage });
        a.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        a.api._calCrqBegin('request', 'p1', 'video', { body: 'cut the start', actionId: 'v1' });
        const b = sandbox({ storage, fetchFails: true });
        b.api._calCrqAfterLoad();
        const st = b.env._calReviewState;
        t(b.post.caption_status === 'Approved' && st.saving['p1|caption'] === true, 'next visit: a waiting approval shows as approved, its buttons off');
        t(st.saving['p1|video'] === true && st.sendingNotes['p1|video'].body === 'cut the start' && st.sendingNotes['p1|video'].id === 'v1', 'next visit: a waiting change request shows its words');
        t(b.api._calCrqOwn('p1', 'video') && b.api._calCrqOwn('p1', 'caption') && !b.api._calCrqOwn('p1', 'graphic'), 'next visit: these parts count as answered from this browser');
        await settle();
        t(b.log.fetches >= 1, 'next visit: the sending starts by itself');
        const c = sandbox({ storage, post: { caption_status: 'For SMM Approval' }, fetchFails: true });
        c.api._calCrqAfterLoad();
        t(c.post.caption_status === 'For SMM Approval', 'next visit: a part that moved on is not painted as approved');
    }
    // 3f. The page goes away in the middle of a press: the rest goes out at once, once, and with the press's own ids.
    {
        const linked = { video_status: 'Client Approval', video_deliverable_id: 'd1', updated_at: 'T1' };
        const s = sandbox({ post: linked });
        s.api._calCrqBegin('approve', 'p1', 'video', { edits: { video_status: 'Approved', client_video_approved_at: 'x' }, serverStatus: { video: 'Client Approval' } });
        s.api._crqLeave(); s.api._crqLeave(); await settle();
        t(s.log.statuses.length === 1 && s.log.statuses[0].requestId === 'calendar:status:p1:video:approved:T1' && s.log.statuses[0].nativeId === 'd1' && !s.log.patches.length,
            'closing on an approval of a linked part: its status goes once, through the work item, under the press\'s own request id');
        const cap = sandbox();
        cap.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        cap.api._crqLeave(); await settle();
        t(!cap.log.patches.length && cap.api._crqMine().length === 1,
            'closing before the caption was read against the team\'s: the approval stays for the next visit, nothing goes unchecked');
        cap.api._calCrqChecked('p1', true);   // 170 has read it
        cap.api._crqLeave(); await settle();
        t(JSON.stringify(cap.log.patches) === JSON.stringify([{ id: 'p1', caption_status: 'Approved', status: 'overall', client_caption_approved_at: 'x' }]) && !cap.log.statuses.length,
            'closing on an approval of a caption: one small card save with its sign-off time');
        const req = sandbox({ post: linked });
        req.api._calCrqBegin('request', 'p1', 'video', { body: 'cut the start', actionId: 'v1' });
        req.api._crqLeave(); await settle();
        t(req.log.statuses.length === 1 && req.log.statuses[0].status === 'tweak' && req.log.comments.length === 1 && req.log.patches.length === 1 && Object.keys(req.log.patches[0]).join() === 'id,video_tweaks',
            'closing on a change request: the words go to the work item and the card, the status through the work item');
        t(req.api._crqMine().length === 1, 'closing: the request stays in the browser until a visit has seen it on the server');
        const keep = sandbox({ post: linked });
        keep.api._calCrqBegin('request', 'p1', 'video', { body: 'Video A: shorter', actionId: 'v1', keepStatus: true });
        keep.api._crqLeave(); await settle();
        t(keep.log.comments.length === 1 && !keep.log.statuses.length, 'closing on a trial version\'s change: the words go, the status is kept');
        const wait = sandbox({ post: linked });
        wait.api._calCrqBegin('request', 'p1', 'video', { body: 'cut the start', actionId: 'v1' });
        wait.api._calCrqFailed('p1', 'video', 'Failed to fetch');
        wait.api._crqLeave(); await settle();
        t(!wait.log.comments.length && !wait.log.patches.length, 'closing on an answer that is only held: nothing goes out unchecked');
        // 3f2. Leaving while a held answer is being read again: the team may have moved the part on.
        for (const [kind, data] of [['approve', { edits: { video_status: 'Approved', client_video_approved_at: 'x' }, serverStatus: { video: 'Client Approval' } }],
            ['request', { body: 'cut the start', actionId: 'v1' }]]) {
            const mid = sandbox({ post: linked, serverRow: { video_status: 'Kasper Approval' }, duringRead: () => { mid.api._crqLeave(); } });
            mid.api._calCrqBegin(kind, 'p1', 'video', data);
            mid.api._calCrqFailed('p1', 'video', 'Failed to fetch');
            await mid.api._calCrqResend(); await settle();
            t(mid.log.fetches === 1 && !mid.log.statuses.length, 'leaving while a held ' + kind + ' is being checked: its status is not sent over the team\'s');
        }
        const passed = sandbox({ post: linked, serverRow: { video_status: 'Client Approval' } });
        passed.api._calCrqBegin('approve', 'p1', 'video', { edits: { video_status: 'Approved', client_video_approved_at: 'x' }, serverStatus: { video: 'Client Approval' } });
        passed.api._calCrqFailed('p1', 'video', 'Failed to fetch');
        await passed.api._calCrqResend();
        t(passed.log.flushes === 1 && !passed.api._crqRun.checking.size, 'a held answer that passed its check goes, and is no longer marked as being checked');
    }
    // 3f2b. A change whose status got through on an earlier try: its words have to be on the card before it is called done.
    {
        const ask = o => { const a = sandbox(Object.assign({ post: { video_status: 'Client Approval' } }, o)); a.api._calCrqBegin('request', 'p1', 'video', { body: 'cut the start', actionId: 'v1' }); return a; };
        const gave = ask({ serverRow: { video_status: 'Tweaks Needed', video_tweaks: '[]' } });
        await gave.api._calCrqWordsLanded('p1', 'video');
        t(gave.log.patches.some(p => /cut the start/.test(p.video_tweaks || '')), 'the status is there and the words are not: the words go now');
        const there = ask({ serverRow: { video_status: 'Tweaks Needed', video_tweaks: JSON.stringify([{ id: 'v1', body: 'cut the start' }]) } });
        await there.api._calCrqWordsLanded('p1', 'video');
        t(!there.log.patches.length, 'the words are there already: nothing is sent twice');
        const line = ask({ fetchFails: true });
        let held = ''; try { await line.api._calCrqWordsLanded('p1', 'video'); } catch (e) { held = e.message; }
        t(/Failed to fetch/.test(held) && line.api._crqMine().length === 1, 'no answer: the change is not called done');
    }
    // 3f3. What an answer was given to decides whether it may still land.
    {
        const DATA = { edits: { video_status: 'Approved', client_video_approved_at: '2026-12-02T10:00:00.000Z' }, serverStatus: { video: 'Client Approval' } };
        const post = { video_status: 'Client Approval', asset_url: 'https://f.io/one' };
        const aged = async (minutes, seen) => {
            const a = sandbox({ post, serverRow: { video_status: 'Client Approval', asset_url: 'https://f.io/one' } });
            a.api._calCrqBegin('approve', 'p1', 'video', DATA);
            a.api._calCrqFailed('p1', 'video', 'Failed to fetch');
            const all = JSON.parse(a.env.localStorage.getItem('sv-client-review-queue-v1')), e = all[Object.keys(all)[0]];
            e.at = Date.now() - minutes * 60000;
            if (!seen) delete e.seen;
            a.env.localStorage.setItem('sv-client-review-queue-v1', JSON.stringify(all));
            await a.api._calCrqResend();
            return a.log.flushes;
        };
        t(await aged(29, false) === 1 && await aged(31, false) === 0, 'an answer kept by the page before this one, which does not say what was seen, is held 30 minutes as it was then');
        t(await aged(31, true) === 1, 'one that says what was seen is held for a week');
        const other = sandbox({ post, serverRow: { video_status: 'Approved', asset_url: 'https://f.io/two' } });
        other.api._calCrqBegin('approve', 'p1', 'video', DATA);
        other.api._calCrqFailed('p1', 'video', 'Failed to fetch');
        await other.api._calCrqResend();
        t(!other.log.patches.length && !other.api._crqMine().length, 'a newer video somebody else approved does not get the client\'s sign-off time');
        const round = sandbox({ post, serverRow: { video_status: 'Client Approval', asset_url: 'https://f.io/two' } });
        round.api._calCrqBegin('request', 'p1', 'video', { body: 'cut the start', actionId: 'v1' });
        round.api._calCrqFailed('p1', 'video', 'Failed to fetch');
        await round.api._calCrqResend(); await settle();
        t(!round.log.tweaks && round.log.comments.length === 1, 'a request about the video before this one arrives as a note, the new round keeps its status');
        const two = sandbox({ serverRow: { caption_status: 'Client Approval' }, draft: { text: 'mine', meta: { conflict: true } } });
        two.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        two.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        await two.api._calCrqResend();
        t(!two.api._crqMine().length && two.post.caption_status === 'Client Approval' && /pick a version on the Sheet/.test(two.log.notes.join()),
            'an approval of a caption with two versions waiting is not shown as approved: the client is told to pick one');
    }
    // 3g. A caption rewritten on the review page: the new words, the note about them and the approval are one answer.
    {
        const OLD = 'old words', NEW = 'new words', note = { id: 'n1', body: 'Changed the caption to: ' + NEW, role: 'client' };
        const waiting = { caption_status: 'Client Approval', caption: OLD };
        // What 170 does at the press, then the approval that follows at once.
        const press = o => {
            const s = sandbox(Object.assign({ post: { caption: OLD } }, o));
            s.post.caption = NEW;
            s.post.caption_comments = [note];
            s.api._calCrqEdit('p1', { was: OLD, note });
            s.api._calCrqBegin('approve', 'p1', 'caption', JSON.parse(JSON.stringify(approveData)));
            return s;
        };
        const whole = save => save && save.caption === NEW && save.caption_status === 'Approved' && JSON.parse(save.caption_tweaks || '[]').some(n => n.id === 'n1');
        const notes = s => (s.post.caption_comments || []).filter(n => n.id === 'n1').length;
        const drop = s => s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');

        const held = press({ serverRow: waiting });
        const entry = held.api._crqMine()[0];
        t(entry.edits.caption === NEW && entry.note.id === 'n1' && entry.prev.caption === OLD && entry.seen.caption === OLD, 'rewritten caption: the words, the note and what the client saw are kept with the approval');
        t(drop(held) === true && held.log.dropped.join() === 'caption,caption_tweaks', 'rewritten caption: a lost connection holds it here, and only here');
        await held.api._calCrqResend();
        t(held.log.saves.length === 1 && whole(held.log.saves[0]) && notes(held) === 1 && !held.api._crqMine().length, 'rewritten caption: words, note and approval go again in one save');
        t(JSON.stringify(held.log.bases) === JSON.stringify([['p1', 'caption', OLD]]), 'rewritten caption: the save is compared with the caption the server holds');

        const landed = press({ serverRow: { caption_status: 'Approved', client_caption_approved_at: 'x', caption: NEW } });
        drop(landed);
        await landed.api._calCrqResend();
        t(!landed.log.flushes && !landed.log.patches.length && !landed.api._crqMine().length, 'rewritten caption: when only the answer was lost, nothing is sent twice');

        const moved = press({ serverRow: { caption_status: 'Client Approval', caption: 'the team rewrote it' } });
        drop(moved);
        await moved.api._calCrqResend();
        t(!moved.log.flushes && moved.log.toTeam.join() === NEW && moved.post.caption === 'the team rewrote it' && !notes(moved), 'rewritten caption: the team rewrote it too, so theirs stays and the client\'s words go as a note');

        const approvedByOther = press({ serverRow: { caption_status: 'Approved', client_caption_approved_at: 'x', caption: OLD } });
        drop(approvedByOther);
        await approvedByOther.api._calCrqResend();
        t(!approvedByOther.log.flushes && approvedByOther.log.toTeam.join() === NEW, 'rewritten caption: approved elsewhere with the old words, so the new ones go as a note');

        const gone = press({ serverRow: null });
        drop(gone);
        await gone.api._calCrqResend();
        t(!gone.log.toTeam.length && /You wrote: "new words"/.test(gone.log.notes.join()), 'rewritten caption: the post is gone, so the client gets the words back');

        const refused = press();
        t(refused.api._calCrqFailed('p1', 'caption', 'HTTP 403') === false && refused.post.caption === OLD && !notes(refused) && !refused.api._crqMine().length, 'rewritten caption: a refusal takes all of it back');

        const late = press({ serverRow: waiting, flushError: 'HTTP 403' });
        drop(late);
        await late.api._calCrqResend();
        t(late.post.caption === OLD && late.log.toTeam.join() === NEW && !late.env._calReviewState.errors['p1|caption'], 'rewritten caption: refused after a wait, the words go to the team as a note');

        const close = press();
        close.api._crqLeave(); await settle();
        t(!close.log.patches.length, 'rewritten caption: closing before it was read against the team\'s sends nothing, it waits for the next visit');
        close.api._calCrqChecked('p1', true);
        close.api._crqLeave(); await settle();
        t(close.log.patches.length === 1 && whole(close.log.patches[0]) && close.log.patches[0].client_caption_approved_at === 'x', 'rewritten caption: closing the page sends all of it in one save');

        const storage = memStorage();
        press({ storage });
        const next = sandbox({ storage, post: { caption: OLD }, fetchFails: true });
        next.api._calCrqAfterLoad();
        t(next.post.caption === NEW && notes(next) === 1 && next.post.caption_status === 'Approved', 'rewritten caption: the next visit shows it as given');

        const again = press({ serverRow: waiting });
        drop(again);
        again.api._calCrqBegin('request', 'p1', 'caption', { body: 'shorter please', actionId: 'a1' });
        const kept = again.api._crqMine().find(e => e.note);
        t(kept && kept.keepStatus === true && kept.edits.caption === NEW && !('caption_status' in kept.edits), 'rewritten caption: a change request after it takes the approval back, not the words');

        // A card that runs trial versions: the versions carry the approval, the words go without it.
        const trial = sandbox({ post: { caption: OLD } });
        trial.post.caption = NEW;
        trial.env._calPendingEdits.p1 = { caption: NEW, caption_tweaks: JSON.stringify([note]) };
        trial.api._calCrqEdit('p1', { was: OLD, note });
        trial.api._calCrqSendEdit('p1'); await settle();
        t(trial.log.saves.length === 1 && trial.log.saves[0].caption === NEW && !('caption_status' in trial.log.saves[0]) && !trial.api._crqMine().length, 'rewritten caption on a trial card: saved without an approval');
    }
    // 3g2. Changes asked one after another. Each keeps its own id, number and time however it gets there.
    {
        const words = [{ id: 'w1', body: 'and the logo too', created_at: new Date(Date.now() - 5000).toISOString() }];
        const waiting = { id: 'p1', client: 'c', caption_status: 'Tweaks Needed', caption_tweaks: '[]' };
        const s = sandbox({ serverRow: waiting, post: { caption_status: 'Tweaks Needed' } });
        s.api._calCrqWords('p1', 'caption', words); await settle(); await settle();
        const shown = s.post.caption_comments || [];
        t(shown.length === 1 && shown[0].id === 'w1' && shown[0].is_tweak === true && shown[0].created_at === words[0].created_at, 'a further change: in the thread at once, with the time it was asked');
        t(s.log.comments.length === 1 && s.log.comments[0].id === 'w1' && s.log.comments[0].tweak && !s.api._crqMine().length, 'a further change: sent once, under its own id, and off the queue');
        t(!s.log.tweaks && !s.log.notes.length, 'a further change: the part is not moved a second time and the client is told nothing');

        const behind = sandbox({ post: { caption_status: 'Tweaks Needed' }, commentFails: 'Failed to fetch' });
        const first = behind.api._calCrqBegin('request', 'p1', 'caption', { body: 'first', actionId: 'a1' });
        behind.api._calCrqWords('p1', 'caption', words, true); await settle();
        const held = behind.api._crqMine().find(e => e.kind === 'words');
        t(first.round === 1 && held && held.round === 2 && behind.log.comments[0].round === 2, 'a further change behind one still being sent is number two');
        const shownFirst = sandbox({ post: { caption_status: 'Tweaks Needed', caption_comments: [{ id: 'a1', body: 'first', is_tweak: true }] } });
        shownFirst.api._calCrqBegin('request', 'p1', 'caption', { body: 'first', actionId: 'a1' });
        shownFirst.api._calCrqWords('p1', 'caption', words, true); await settle();
        t(shownFirst.log.comments[0].round === 2, 'and still number two when the first is in the thread already');
        t(held.actionId === 'w1' && !behind.api._crqRun.inflight.has('p1|caption|w1'), 'the page went away and the send failed: it stays for the next visit');
        behind.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        behind.api._crqRun.replaying.add('p1|caption');
        const again = behind.api._calCrqBegin('request', 'p1', 'caption', { body: 'first' });
        t(again.round === 1 && again.at === first.at && again.actionId === 'a1', 'the first one sent again is still number one, asked at the same time');

        const leaves = sandbox({ post: { caption_status: 'Tweaks Needed' } });
        leaves.api._calCrqWords('p1', 'caption', words, true); await settle();
        leaves.api._crqLeave(); await settle();
        t(leaves.log.comments.length === 1 && !leaves.api._crqMine().length, 'the page goes away: a further change is sent once');
        t(leaves.log.events.join() === 'sv-client-leaving', 'the page goes away: the review page is told, to hand over what still waits');
        leaves.env.navigator.onLine = false;
        leaves.api._crqLeave();
        t(leaves.log.events.length === 2, 'and told without internet too');
    }
    // 3g3. Comments. One the connection cut off goes again by itself; one the server refused keeps its "Tap to retry".
    {
        const at = Date.now();
        const s = sandbox({ outbox: [
            { id: 'cut', pid: 'p1', comp: 'video', state: 'failed', error: 'Failed to fetch', at },
            { id: 'shut', pid: 'p1', comp: 'video', state: 'sending', closed: true, at },
            { id: 'refused', pid: 'p1', comp: 'video', state: 'failed', error: 'HTTP 403', at },
            { id: 'old', pid: 'p1', comp: 'video', state: 'failed', error: 'Failed to fetch', at: at - 8 * DAY }
        ] });
        await s.api._calCrqResend();
        t(s.log.resent.join() === 'cut,shut', 'comments: a refused one and one from last week wait for the person, the cut-off ones do not');
        s.env.navigator.onLine = false;
        await s.api._calCrqResend();
        t(s.log.resent.length === 2, 'comments: nothing is tried without internet');

        const leave = sandbox({ outbox: [
            { id: 'n1', pid: 'p1', comp: 'video', state: 'sending', at },
            { id: 'n2', pid: 'p1', comp: 'video', state: 'sending', is_tweak: true, at }
        ], post: { video_comments: [{ id: 'n1', body: 'love it', author: 'Client', role: 'client' }, { id: 'n2', body: 'change it', is_tweak: true }] } });
        leave.api._crqLeave(); leave.api._crqLeave(); await settle();
        t(leave.log.comments.map(c => c.id).join() === 'n1' && leave.log.comments[0].tweak === false, 'the page goes away: a comment still on its way is sent once; one that moves the part waits for the next visit');
    }
    // 3h. What a press has to look up is read before the press.
    {
        const s = sandbox();
        s.api._calCrqAfterLoad();
        t(s.log.reads === 1 && !s.log.found, 'posts loaded: who may write is read once');
        s.api._calCrqAfterLoad();
        t(s.log.reads === 1, 'posts loaded again: not read again');
        s.api._calCrqWarm('p1', 'video');
        t(s.log.reads === 2 && s.log.found === 1, 'the change box opens: read again, and the work item behind the part is looked up');
    }
    // 3i. What the queue keeps is not announced as a failure.
    {
        const s = sandbox();
        t(!s.api._calCrqKeeps(new TypeError('Failed to fetch')), 'nothing held: a failed save is announced as before');
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        t(s.api._calCrqKeeps(new TypeError('Failed to fetch')) && !s.api._calCrqKeeps(new Error('HTTP 403')), 'held: a lost connection is not announced, a refusal is');
    }
    {
        const s = sandbox({ tweakStarts: true });
        s.api._calCrqBegin('request', 'p1', 'caption', { body: 'x', actionId: 'a1' });
        const at0 = s.api._crqMine()[0].at;
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        s.env._calReviewRequestTweak = null;
        t(s.api._crqMine()[0].actionId === 'a1', 'a held change request keeps its action id');
        const s3 = sandbox();
        s3.api._calCrqBegin('request', 'p1', 'caption', { body: 'y' });
        const minted = s3.api._crqMine()[0].actionId;
        t(!!minted && s3.env._calReviewState.draftActionIds['p1|caption'] === minted, 'a new change request gets its action id stored before the first send');
        t(at0 > 0, 'a held change request keeps its click time');
    }
    // 4. Storage unavailable: the toast still comes down after a successful save.
    {
        const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
        const s = sandbox({ storage: broken });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        t(s.log.toasts[0] === 'Sending...', 'no storage: "Sending..." still shows');
        s.api._calCrqDone('p1', 'caption');
        t(s.log.toasts[1] === 'Approved' && !s.api._crqMine().length, 'no storage: "Sending..." gives way to "Approved" on success');
        const s2 = sandbox({ storage: broken });
        s2.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s2.api._calCrqFailed('p1', 'caption', 'HTTP 403');
        t(s2.log.hides >= 1, 'no storage: "Sending..." is taken down on failure');
        const s3 = sandbox({ storage: broken, serverRow: { caption_status: 'Client Approval' } });
        s3.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        t(s3.api._calCrqFailed('p1', 'caption', 'Failed to fetch') === true, 'no storage: a lost connection still holds the answer for this visit');
        await s3.api._calCrqResend();
        t(s3.log.flushes === 1 && !s3.api._crqMine().length, 'no storage: and it is sent once the connection is back');
    }
    // 5. A native approval committed, but its source card is awaiting repair.
    // Match the exact queued status and sign-off values; a sibling's success
    // cannot make a refused whole-post approval sound saved.
    {
        const s = sandbox();
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        Object.assign(s.post, approveData.edits, {
            _writeUiRetrySourceAt: '2026-09-26T12:00:00Z',
            _writeUiRetryEdits: { ...approveData.edits },
            _saveError: 'HTTP 403'
        });
        t(s.api._calCrqFailed('p1', 'caption', 'HTTP 403') === false, 'committed approval: refused source save is final for the send queue');
        t(s.log.notes[0] === 'Approval saved; card still syncing | Your approval was saved. The card will retry syncing automatically. If the warning remains, tell your team.',
            'committed approval: the notice describes the saved approval and pending card sync');
        t(s.api._crqMine().length === 0 && s.post._writeUiRetrySourceAt && s.post.caption_status === 'Approved',
            'committed approval: the queue is dropped while the card repair stays armed');
    }
    {
        const storage = memStorage();
        const s = sandbox({ storage });
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        Object.assign(s.post, approveData.edits, {
            _writeUiRetrySourceAt: '2026-09-26T12:00:00Z',
            _writeUiRetryEdits: { ...approveData.edits }
        });
        s.api._calCrqFailed('p1', 'caption', 'Failed to fetch');
        const all = JSON.parse(storage.getItem('sv-client-review-queue-v1'));
        Object.values(all).forEach(e => { e.at = Date.now() - 8 * DAY; });
        storage.setItem('sv-client-review-queue-v1', JSON.stringify(all));
        await s.api._calCrqResend();
        t(s.log.notes[0].startsWith('Approval saved; card still syncing') && s.post.caption_status === 'Approved',
            'aged queue entry: a committed approval remains visible with the honest notice');
        t(s.api._crqMine().length === 0 && s.log.fetches === 0,
            'aged queue entry: the source repair owns syncing without another send');
    }
    {
        const s = sandbox();
        s.api._calCrqBegin('approve', 'p1', 'caption', approveData);
        s.api._calCrqFailed('p1', 'caption', 'HTTP 403');
        t(/Your approval was not saved.*nothing was saved/.test(s.log.notes[0]),
            'pre-commit refusal: the unsaved notice remains');
    }
    {
        const allEdits = {
            status: 'Approved', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved',
            client_video_approved_at: 'v', client_graphic_approved_at: 'g', client_caption_approved_at: 'c'
        };
        const s = sandbox();
        s.api._calCrqBegin('approve', 'p1', 'all', { edits: allEdits });
        Object.assign(s.post, allEdits, {
            _writeUiRetrySourceAt: '2026-09-26T12:00:00Z',
            _writeUiRetryEdits: { ...allEdits }
        });
        delete s.post._writeUiRetryEdits.graphic_status;
        delete s.post._writeUiRetryEdits.client_graphic_approved_at;
        s.api._calCrqFailed('p1', 'all', 'HTTP 403');
        t(/Your approval was not saved/.test(s.log.notes[0]) && !/card still syncing/.test(s.log.notes[0]),
            'mixed whole-post refusal: a committed sibling cannot certify the refused component');
        const complete = sandbox();
        complete.api._calCrqBegin('approve', 'p1', 'all', { edits: allEdits });
        Object.assign(complete.post, allEdits, {
            _writeUiRetrySourceAt: '2026-09-26T12:00:00Z',
            _writeUiRetryEdits: { ...allEdits }
        });
        complete.api._calCrqFailed('p1', 'all', 'HTTP 403');
        t(/Approval saved; card still syncing/.test(complete.log.notes[0]),
            'complete whole-post approval: every status and sign-off is covered');
    }
    {
        const s = sandbox();
        s.api._calCrqBegin('request', 'p1', 'caption', { body: 'x', actionId: 'a1' });
        s.post._writeUiRetrySourceAt = '2026-09-26T12:00:00Z';
        s.post._writeUiRetryEdits = { ...approveData.edits };
        s.api._calCrqFailed('p1', 'caption', 'HTTP 403');
        t(/Your change request was not saved/.test(s.log.notes[0]),
            'request-change refusal keeps its existing copy');
    }
    if (failed) { console.error('client-review-queue-behavior: ' + failed + ' check(s) failed'); process.exit(1); }
    console.log('client-review-queue-behavior: all checks passed');
})();
