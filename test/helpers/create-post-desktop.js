'use strict';

// Keep both requests in the same calendar and page. Separate pages would
// hide a reply reaching a later instance of Create Post.
module.exports = async function createPostDesktop({ page, ok, cors, clock }) {
  const overlay = page.locator('#calNativePostOverlay');
  const start = page.locator('#calNativePostCreate');
  const name = overlay.locator('.cal-native-name-input').first();
  const focused = selector => page.evaluate(s => document.activeElement?.matches(s), selector);
  const x = '#calNativePostOverlay .cal-import-x';
  ok(await page.evaluate(() => document.getElementById('calNativePostOverlay').contains(document.activeElement)),
    'the form takes focus as soon as it opens');
  ok(await page.locator(x).evaluate(el => {
    const style = selector => getComputedStyle(document.querySelector(selector));
    return getComputedStyle(el).borderRadius === '7px' && style('#calNativePostCreate').borderRadius === '7px' &&
      style('.cal-native-name-optional').color === style('.cal-native-name-label').color;
  }), 'desktop Close and Create use status corners and the optional hint uses label ink');
  await page.focus(x);
  await page.keyboard.press('Shift+Tab');
  ok(await focused('#calNativePostCreate'), 'Shift+Tab wraps to Create post');
  await page.keyboard.press('Tab');
  ok(await focused(x), 'Tab wraps back to Close');
  await name.focus();
  await page.evaluate(() => showConfirm('Continue?', 'Review this change.', () => {}, 'Continue', 'Also check this'));
  ok(await focused('#confirmOverlay button:not(.primary)'), 'an open confirmation starts on the safe option');
  await page.keyboard.press('Shift+Tab');
  ok(await focused('#confirmCheck'), 'the optional checkbox is in the keyboard order');
  await page.keyboard.press('Shift+Tab');
  ok(await focused('#confirmYes'), 'reverse Tab stays in the top dialog');
  await page.keyboard.press('Escape');
  ok(await focused('.cal-native-name-input'), 'closing a confirmation returns to the editing control');
  await page.evaluate(() => showNotify('Done', 'Nothing else to do.', {
    returnTo: () => document.getElementById('calNativeBatchName'),
  }));
  await page.keyboard.press('Tab');
  await page.keyboard.type('x');
  ok(await focused('#confirmYes') && !await name.inputValue(), 'typing behind a notice cannot edit a title');
  await page.keyboard.press('Enter');
  ok(await focused('#calNativeBatchName'), 'the notice resolves its return target on dismissal');
  const close = async () => {
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'detached', timeout: 3000 });
  };
  await close();
  const batches = /\/rest\/v1\/batches\?/;
  let releaseList;
  const holdList = new Promise(resolve => { releaseList = resolve; });
  let releaseCurrent, releaseEditors;
  const currentList = new Promise(resolve => { releaseCurrent = resolve; });
  const editorList = new Promise(resolve => { releaseEditors = resolve; });
  const gateway = /\/functions\/v1\/production-write/;
  async function editors(route) {
    const req = route.request();
    if (req.method() !== 'POST' || req.postDataJSON()?.action !== 'intake_editor_options') return route.fallback();
    await editorList;
    const { surface, client_slug } = req.postDataJSON();
    await route.fulfill({ headers: cors, json: {
      ok: true, complete: true, team: 'video', surface, client_slug, lane: 'native',
      contract: 'intake-editor-options-v1', editors: [{ id: 'sample', name: 'Editor', openCount: 0 }],
    } });
  }
  let lists = 0;
  async function list(route) {
    const req = route.request(), params = new URL(req.url()).searchParams;
    if (req.method() === 'GET' && params.get('select')?.includes('description')) {
      const id = params.get('id').slice(3);
      return route.fulfill({ headers: cors, json: [{ id, description: 'Words for ' + id, updated_at: clock }] });
    }
    if (req.method() !== 'GET' || !params.get('select')?.includes('linear_parent_ids')) return route.fallback();
    const first = ++lists === 1;
    if (first) await holdList;
    else await currentList;
    const row = {
      id: first ? 'earlier' : 'current', name: first ? 'Earlier' : 'Current',
      team: null, purpose: 'calendar', status: 'active', linear_parent_ids: {},
      client_slug: params.get('client_slug').slice(3), created_at: clock, updated_at: clock,
    };
    const more = Array.from({ length: 7 }, (_, i) => ({
      ...row, id: 'item-' + i, name: 'Batch ' + i, created_at: new Date(Date.parse(clock) - (i + 1) * 86400000).toISOString(),
    }));
    await route.fulfill({ headers: cors, json: [row, ...more] });
  }
  await page.route(batches, list);
  const opening = page.waitForRequest(req => batches.test(req.url()) && req.method() === 'GET'
    && new URL(req.url()).searchParams.get('select')?.includes('linear_parent_ids'));
  const first = page.evaluate(() => _calOpenNativePost());
  await opening;
  await close();
  await page.route(gateway, editors);
  const second = page.evaluate(() => _calOpenNativePost());
  await name.waitFor();
  ok(await start.isDisabled() && await page.locator('#calNativeBatchWait').isVisible(),
    'names are editable before either reply and the submission guard stays in place');
  await name.focus();
  await page.keyboard.insertText('A draft');
  const original = await name.elementHandle();
  releaseCurrent();
  await second;
  ok(await original.evaluate(el => el === document.activeElement && el.isConnected),
    'the batch list keeps the same input under the caret');
  await page.keyboard.press('Control+z');
  ok(!await name.inputValue(), 'Undo still reaches the words typed while loading');
  const previous = page.locator('#calNativePrevBatchRadio');
  await previous.click();
  releaseList();
  await first;
  ok(await previous.isChecked() && await previous.getAttribute('data-batch-id') === 'current',
    'the earlier list cannot replace the selected batch after a close and reopen');
  const search = page.locator('#calNativeBatchFilter');
  const description = page.locator('#calNativeDesc');
  const picker = page.getByRole('combobox', { name: 'Choose a batch' });
  ok(await picker.count() === 1 && !await overlay.locator('select').count(), 'batch choices use the shared menu');
  await picker.press('ArrowDown');
  await page.keyboard.press('End');
  ok(await focused('#calNativePrevBatchMenu [data-value="item-6"]'), 'End reaches the last batch');
  releaseEditors();
  await page.locator('#calNativeEditorBtn:enabled').waitFor({ timeout: 5000 });
  await page.unroute(gateway, editors);
  ok(await focused('#calNativePrevBatchMenu [data-value="item-6"]') && await picker.getAttribute('aria-expanded') === 'true',
    'the editor reply leaves the open batch list and its highlighted row in place');
  await page.keyboard.press('Escape');
  ok(await focused('#calNativePrevBatchBtn') && await previous.getAttribute('data-batch-id') === 'current',
    'Escape closes only the list without choosing the focused option');
  await picker.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  ok(await previous.getAttribute('data-batch-id') === 'item-6' && await focused('#calNativePrevBatchBtn'),
    'Enter commits the chosen batch and returns to its button');
  await description.waitFor();
  await picker.click();
  await page.keyboard.press('Tab');
  ok(await focused('#calNativeDesc'), 'Tab leaves the menu for the editor without a hidden stop');
  await search.fill('Batch 5');
  await description.waitFor();
  await description.fill('Edit the right batch');
  await search.fill('');
  await page.evaluate(() => _calRenderNativePostChoice());
  ok(await previous.getAttribute('data-batch-id') === 'item-5' && await description.textContent() === 'Edit the right batch',
    'a delayed repaint keeps the visible choice and its description');
  await search.fill('Nothing like this');
  ok(await picker.isDisabled() && !await description.count() && !await page.locator('#calNativeReceipt').isVisible(),
    'no match leaves neither an editable description nor a misleading preview');
  await search.press('Escape');
  ok(!await search.inputValue() && await focused('#calNativeBatchFilter') && await picker.isEnabled(),
    'Escape in a filter clears the query before closing the window');
  await search.fill('Batch 5');
  await description.waitFor();
  ok(await description.textContent() === 'Edit the right batch', 'returning to a match brings back only its own text');
  await search.press('Escape');
  await page.unroute(batches, list);
  await close();

  await page.evaluate(() => _calOpenNativePost());
  const count = page.locator('#calNativePostCount');
  await count.fill('3');
  ok(await overlay.locator('.cal-native-name-input').count() === 3 && await focused('#calNativePostCount'),
    'the names settle before leaving the count');
  await name.click();
  await page.keyboard.type('Keep this title');
  ok(await focused('.cal-native-name-input') && await name.inputValue() === 'Keep this title',
    'the first click after typing a count takes the next words');
  await overlay.locator('.cal-native-name-input').last().fill('Third post');
  await count.fill('1');
  await count.fill('3');
  ok(await overlay.locator('.cal-native-name-input').last().inputValue() === 'Third post',
    'lowering and raising the count restores the last name');
  await count.fill('1');
  await count.press('Tab');
  let releaseWrite;
  const holdWrite = new Promise(resolve => { releaseWrite = resolve; });
  let submissions = 0;
  const isCreate = req => req.method() === 'POST' && gateway.test(req.url())
    && req.postDataJSON()?.operation === 'intake_create';
  async function refuse(route) {
    if (!isCreate(route.request())) return route.fallback();
    submissions++;
    await holdWrite;
    await route.fulfill({ headers: cors, status: 409, json: { ok: false, error: 'batch_team_mismatch' } });
  }
  await page.route(gateway, refuse);
  await Promise.all([page.waitForRequest(isCreate), start.click()]);
  await page.evaluate(() => _calRenderNativePostChoice());
  await page.keyboard.press('Tab');
  ok(await focused('#calNativePostOverlay [role=dialog]'), 'Tab stays inside the busy window');
  ok(await start.isDisabled() && await name.evaluate(el => !!el.closest('[inert]')),
    'late editor results cannot reopen a submitted form or invite unsaved edits');
  await page.keyboard.press('Escape');
  await page.evaluate(() => _calSubmitNativePost());
  ok(await overlay.isVisible() && submissions === 1, 'Escape and a second submit leave the first request alone');
  releaseWrite();
  await page.locator('#calNativePostError').waitFor({ timeout: 5000 });
  ok(await start.isEnabled() && await name.inputValue() === 'Keep this title' && submissions === 1,
    'a refusal is visible, with the original text and one usable button');
  await name.fill('');
  await page.unroute(gateway, refuse);
  await close();

  // One real Create Post interaction, with all writes intercepted. A
  // partially refused create still has to show the rows already accepted.
  let jobs = 0;
  const attempts = [];
  const cards = /\/functions\/v1\/(calendar-card-write|calendar-upsert)\b/;
  async function approve(route) {
    if (!isCreate(route.request())) return route.fallback();
    const body = route.request().postDataJSON();
    jobs++;
    await route.fulfill({ headers: cors, status: 201, json: {
      ok: true, native_committed: true, mirror_pending: false, batch: { id: 'demo' },
      items: body.items.map((item, i) => ({
        id: 'task-' + i, item_index: i, title: item.title, team: item.team, card_id: item.card_id,
        video_number: item.videoNumber, origin: 'calendar',
      })),
    } });
  }
  async function saveCard(route) {
    if (route.request().method() !== 'POST') return route.fallback();
    const post = route.request().postDataJSON().post;
    if (!post) return route.fallback();
    attempts.push(post.id);
    if (attempts.length === 2) return route.fulfill({ headers: cors, status: 503, json: { ok: false } });
    await route.fulfill({ headers: cors, json: { ok: true, post, native_committed: true, outcome: 'committed_exact' } });
  }
  const client = await page.evaluate(() => calClientSlug(calState.client));
  const authority = /\/rest\/v1\/syncview_runtime_flags\?.*calendar_upsert_ef_clients/;
  const allow = route => route.request().method() === 'GET'
    ? route.fulfill({ headers: cors, json: [{ key: 'calendar_upsert_ef_clients', value: { clients: [client] } }] })
    : route.fallback();
  await page.route(authority, allow);
  await page.route(gateway, approve);
  await page.route(cards, saveCard);
  await page.evaluate(async () => {
    calState.posts = [];
    calState.view = 'organizer';
    calState.loading = false;
    calState.error = '';
    await _calOpenNativePost();
    const render = window._calRenderBody;
    window.__drawnCounts = [];
    window._calRenderBody = function (opts) {
      if (calState.posts.length) window.__drawnCounts.push(calState.posts.length);
      return render.apply(this, arguments);
    };
  });
  await page.locator('#calNativePostCountUp').click({ clickCount: 2 });
  ok(await overlay.locator('.cal-native-name-input').count() === 3, 'adding two posts shows three name fields');
  await start.click();
  await page.locator('#calNativePostError').waitFor({ timeout: 5000 });
  ok(jobs === 1 && attempts.length === 2 && await page.evaluate(() =>
    window.__drawnCounts.join() === '1' && calState.posts.length === 1 && _linearIntakeRead().completed_card_ids.length === 1),
    'a refusal draws the first accepted card and keeps its checkpoint');
  await start.click();
  await page.locator('.sv-toast.show').waitFor({ timeout: 5000 });   // a post that is simply saved is said in a small note, not in a box to close (OPEN_REPAIRS 920)
  ok(jobs === 1 && attempts.length === 4 && attempts[1] === attempts[2] && new Set(attempts).size === 3,
    'retry resumes the same request and writes only the missing cards');
  ok(await page.evaluate(() => window.__drawnCounts.join() === '1,3' && calState.posts.length === 3 &&
    calState.focusPid === calState.posts[0].id && !_linearIntakeRead()),
    'the remaining cards draw together, focus goes to the first and the saved request clears');
  await page.unroute(gateway, approve);
  await page.unroute(cards, saveCard);
  await page.unroute(authority, allow);
};
