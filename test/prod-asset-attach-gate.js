'use strict';
/*
 * An unread asset state is not a refusal, and it is not a wait either.
 *
 * Reported 2026-08-25: the graphics designer could not attach a link. The deliverable was healthy, assigned to her,
 * attribution resolved, card linked, sync clean, and her role pairing permits both the attachment and the protected
 * asset read. The mechanism is a lifetime mismatch: a refresh makes the read of a panel stale while the panel keeps
 * showing the values from the last one. A click seconds later landed on a state that was merely UNREAD and was answered
 * with "Refresh protected asset access before replacing the canonical deliverable", about a panel that looked perfectly
 * ready. After that the click loaded first and opened when the answer landed, 1.1 seconds later on every press.
 *
 * Since 21 Dec 2026 the editor opens at the press. What the old gate protected must stay: a link that nobody has seen is
 * never replaced. So the check moved to where it belongs, to the save: nothing is sent before the links have been read,
 * and a link that turns out to be there is shown first.
 *
 * The shipped editor (src/index/210) runs here; the read is landed by hand.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunction } = require('./helpers/extract-function.js');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const SPECS = /const PROD_ASSET_SPECS = Object\.freeze\(\[[\s\S]*?\]\);/.exec(INDEX)[0];
const CODE = SPECS + '\n' + [
  '_prodAssetSpec', '_prodAssetWriteOperation', '_prodAssetSlotLabel', '_prodWriteTeam', '_prodLinkSource', '_prodFillAssetEditor',
  '_prodOpenAssetEditor', '_prodCloseAssetEditor', '_prodBeginAssetEdit', '_prodLinkSeen', '_prodAssetDraftInput', '_prodCancelAssetEdit',
  '_prodLinkTrouble', '_prodSaveAsset'
].map(name => extractFunction(INDEX, name)).join('\n')
  + '\n({ press: _prodBeginAssetEdit, type: _prodAssetDraftInput, save: _prodSaveAsset, cancel: _prodCancelAssetEdit, seen: _prodLinkSeen });';

const FILE = 'https://drive.test/file';
const OTHER = 'https://drive.test/other';
// The panel of one issue. read: the links that a read has already brought here.
function panel({ team = 'graphics', batchId = 'b1', read = null, error = '', canWrite = true } = {}) {
  const issue = { id: 'd1', team, batchId, updatedRaw: 'T1' };
  const state = {
    status: read ? 'ready' : error ? 'error' : 'idle', complete: !!read, error, assets: read || { deliverable_file: { url: '', state: 'checking' } },
    scopeSignature: read ? 'client-a|' + team : '', editing: '', draft: '', seen: null, refused: {}, saveAsked: false, writeError: ''
  };
  const calls = { toasts: [], reads: [], saved: [] };
  const live = vm.runInNewContext(CODE, {
    URL, CSS: { escape: String }, setTimeout: () => {}, document: { querySelector: () => null },
    _prodIssue: () => issue, _prodAssetState: () => state, _prodBatch: id => ({ id, updated_at: 'B1' }), _prodSavesLink: () => null,
    _prodCanWrite: () => canWrite, _prodWriteGateText: () => (canWrite ? '' : 'Your staff role cannot perform this action.'),
    _prodWriteErrorText: error => 'refused: ' + error.code, _prodToast: text => calls.toasts.push(String(text)), _prodRefreshAssetSurfaces: () => {},
    _prodEnsureAssets: (id, force) => calls.reads.push(!!force),
    _prodSavesPut: (op, of, value, seen, said) => calls.saved.push({ op, value, seen: Object.assign({}, seen), said })
  });
  return {
    state, calls,
    press: slot => live.press('d1', slot), type: value => live.type('d1', value), save: () => live.save(null, 'd1'), cancel: () => live.cancel('d1'),
    // What _prodEnsureAssets does when the answer is here.
    land(assets) { Object.assign(state, { assets, status: 'ready', complete: true, error: '', scopeSignature: 'client-a|' + team }); live.seen(issue, state); }
  };
}

console.log('1. The reported case: a refresh made the state stale, the panel looks ready');
{
  const p = panel();
  p.press();
  ok(p.calls.toasts.length === 0, 'an UNREAD state does not scold the reader about refreshing access');
  ok(p.state.editing === 'deliverable_file', 'the editor opens at the press');
  ok(p.calls.reads.join() === 'false', 'and the links are asked for behind it');
  p.land({ deliverable_file: { url: FILE } });
  ok(p.state.draft === FILE && p.calls.saved.length === 0, 'the link that is there fills in when the read lands, and nothing is sent by itself');
  p.type(OTHER);
  p.save();
  ok(p.calls.saved.length === 1 && p.calls.saved[0].value === OTHER && p.calls.saved[0].seen.value === FILE,
    'saving another one replaces the link that was seen, by name');
  ok(p.state.editing === '', 'and closes the editor');
}

console.log('2. Save before the read has landed');
{
  const p = panel();
  p.press();
  p.type(' ' + FILE + ' ');
  p.save();
  ok(p.calls.saved.length === 0 && p.state.editing === 'deliverable_file' && p.state.saveAsked, 'nothing is sent while nobody knows what it would replace');
  p.land({ deliverable_file: { url: '' } });
  ok(p.calls.saved.length === 1 && p.calls.saved[0].value === FILE && p.calls.saved[0].op === 'attachment' && p.state.editing === '',
    'the slot turns out to be empty: it is sent, once, without another press');
}
{
  const p = panel();
  p.press();
  p.type(FILE);
  p.save();
  p.land({ deliverable_file: { url: OTHER } });
  ok(p.calls.saved.length === 0 && p.state.draft === FILE && /There is a link here already, shown above\. Save again to replace it\./.test(p.state.writeError),
    'there is another link already: it is not replaced, the reader is told, and what was typed stays');
  p.save();
  ok(p.calls.saved.length === 1 && p.calls.saved[0].seen.value === OTHER, 'pressing Save again, having seen it, replaces it');
}
{
  const p = panel();
  p.press();
  p.type(FILE);
  p.save();
  p.cancel();
  p.land({ deliverable_file: { url: '' } });
  ok(p.calls.saved.length === 0, 'Cancel while it waits: nothing is sent when the read lands');
}
{
  const p = panel();
  p.press();
  p.type(FILE);
  p.save();
  ok(p.calls.saved.length === 0 && p.calls.reads.length === 2, 'a read that is thrown away sends nothing, and pressing Save asks for another one');
}

console.log('3. A read that failed');
{
  const p = panel({ error: 'Asset access was denied.' });
  p.press();
  ok(p.state.error === 'Asset access was denied.' && p.calls.reads.join() === 'true', 'the reason stays on the panel and the read is tried again');
  p.type(FILE);
  p.save();
  ok(p.calls.saved.length === 0 && p.calls.reads.join() === 'true,true', 'nothing is sent on a read that failed, however often Save is pressed');
}
ok(/_prodState\.assets\.set\(id, current\);\s*_prodLinkSeen\(issue, current\);/.test(INDEX), 'the shipped read hands its links to an open editor when it lands');
ok((INDEX.match(/current\.status = 'error';\s*current\.complete = false;\s*current\.saveAsked = false;/g) || []).length === 2,
  'and a read that fails, or cannot start, lets go of the save that waited for it');

console.log('4. A state that is ready');
{
  const p = panel({ read: { deliverable_file: { url: FILE } } });
  p.press();
  ok(p.state.editing === 'deliverable_file' && p.state.draft === FILE && p.calls.reads.length === 0, 'opens straight away with its link and reads nothing');
}

console.log('5. The write gate still comes first, and it is one gate for both teams');
['graphics', 'video'].forEach(team => {
  const refused = panel({ team, read: { deliverable_file: { url: FILE } }, canWrite: false });
  refused.press();
  ok(refused.state.editing === '' && /staff role/.test(refused.calls.toasts[0] || ''), team + ': a row the person may not write is refused, with the reason');
  /* 2026-08-30: video used to be refused by a second team clause that duplicated _prodCanWrite and could disagree with
     the renderer, once in the press and once in the callback of the read, which passed every visible gate and then
     silently never opened. */
  const ready = panel({ team, read: { deliverable_file: { url: FILE } } });
  ready.press();
  const unread = panel({ team });
  unread.press();
  ok(ready.state.editing === 'deliverable_file' && unread.state.editing === 'deliverable_file', team + ': a row the person may write opens, read or not');
});

console.log('6. The slot the click named is the slot that opens');
{
  /* `editing` used to be a boolean, because exactly one slot was writable. A boolean would have let a Raw footage edit
     save itself into the canonical deliverable. */
  const p = panel({ read: { deliverable_file: { url: FILE }, raw_footage: { url: OTHER, writeBatchId: 'b2', writeBatchUpdatedAt: 'B2' } } });
  p.press('raw_footage');
  ok(p.state.editing === 'raw_footage' && p.state.draft === OTHER, 'the editor opens on the slot the row asked for, not on deliverable_file');
  p.type('');
  p.save();
  const [saved] = p.calls.saved;
  ok(saved.op === 'batch_asset' && saved.value === '' && saved.seen.slot === 'raw_footage' && saved.seen.batch === 'b2' && saved.seen.stamp === 'B2',
    'and is saved into that slot, on the batch that holds it. A folder link may be cleared');
  const orphan = panel({ batchId: '', read: { raw_footage: { url: '' } } });
  orphan.press('raw_footage');
  // A batch slot targets the BATCH row. Refusing here keeps the reader from a 400 that reads like a permission problem.
  ok(orphan.state.editing === '' && /batch/i.test(orphan.calls.toasts[0] || ''), 'an issue without a batch refuses a folder edit, and says that is why');
}

console.log('7. The filming plan is refused as unwritable, not as forbidden');
{
  // It has no write operation anywhere: a write-gate sentence would imply that some other role could do it.
  const p = panel({ read: {} });
  p.press('filming_plan');
  ok(p.state.editing === '', 'it never opens an editor');
  ok(/not editable/i.test(p.calls.toasts[0] || '') && !/role/i.test(p.calls.toasts[0] || ''), 'and the refusal says it is not editable, rather than blaming the reader\'s role');
}

console.log('8. What can never be saved is said at once');
[['', 'Paste or select a deliverable link first.'], ['http://drive.test/file', 'refused: invalid_artifact_url'], ['not a link', 'refused: invalid_artifact_url'],
  ['https://me:secret@drive.test/file', 'refused: invalid_artifact_url']].forEach(([typed, said]) => {
  const p = panel({ read: { deliverable_file: { url: FILE } } });
  p.press();
  p.type(typed);
  p.save();
  ok(p.calls.saved.length === 0 && p.state.writeError === said && p.state.editing === 'deliverable_file', JSON.stringify(typed) + ' is not sent and the editor stays open with the reason');
});

console.log(failures === 0 ? '\nAll asset-attach gate checks passed.' : '\n' + failures + ' check(s) FAILED.');
process.exit(failures === 0 ? 0 : 1);
