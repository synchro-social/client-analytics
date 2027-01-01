const F = require('../fixtures/review-stage-fixture.js');
const NAMES = ['All three new', 'Video recut', 'New thumbnail', 'Caption only', 'Carousel post'];
exports.mk = seed => {
  const base = seed.cards[0], note = t => JSON.stringify([{ id: 'n' + t, role: 'kasper', is_tweak: true, round: 1, body: t, author: 'Kasper', created_at: '2026-12-29T10:00:00Z', done: false }]);
  seed.cards = Array.from({ length: 40 }, (_, i) => {
    const k = i % 5, c = Object.assign(JSON.parse(JSON.stringify(base)), { id: 'q' + i, name: NAMES[k] + ' ' + i, order_index: i, video_deliverable_id: 'dv_q' + i, comments: [], graphic_comments: [], caption_comments: [] });
    if (k === 1) { c.video_tweaks = note('Cut the first pause.'); c.graphic_status = c.caption_status = 'Approved'; }
    if (k === 2) { c.graphic_tweaks = note('Bigger title please.'); c.video_status = c.caption_status = 'Approved'; }
    if (k === 3) c.video_status = c.graphic_status = 'Approved';
    if (k === 4) { c.video_status = 'N/A'; c.asset_url = ''; }
    return c;
  });
};
