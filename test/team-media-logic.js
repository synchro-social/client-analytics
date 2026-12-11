'use strict';
// team-media rules (2026-12-11): staff roles only, a private bucket, the video plus screenshot paths only.
const assert = require('node:assert');
(async () => {
  const m = await import('../supabase/functions/team-media/logic.mjs');
  assert.equal(m.VIDEO, 'onboarding-720p.mp4');
  assert.deepEqual(m.picturePaths(['v3/cal.jpg', 'v4/hov.jpg', 'v3/cal.jpg', 'v3/slackA.jpg']), ['v3/cal.jpg', 'v4/hov.jpg', 'v3/slackA.jpg'], 'keeps screenshots once, capitals included (slackA was refused live, 11 Dec)');
  assert.deepEqual(m.picturePaths(['../x.jpg', 'v3/../x.jpg', 'onboarding-720p.mp4', 'x/cal.jpg', 'v3/cal.png', null, 5]), [], 'refuses anything that is not a screenshot path');
  assert.deepEqual(m.picturePaths('v3/cal.jpg'), [], 'needs a list');
  assert.equal(m.picturePaths(Array.from({ length: 200 }, (_, i) => 'v3/p' + i + '.jpg')).length, m.MAX_PICTURES, 'caps the list');
  assert.deepEqual(m.ALLOWED_ROLES, ['admin', 'smm', 'creative']);
  assert.equal(m.BUCKET, 'syncview-team-media');
  assert.ok(m.SIGN_SECONDS > 0 && m.SIGN_SECONDS <= 6 * 3600, 'links are short-lived');
  console.log('team-media logic: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
