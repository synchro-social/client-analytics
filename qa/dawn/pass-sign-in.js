// Sign a robot's page in with its own password (a personal pass, svp_...; docs/ops/STAFF_SIGN_IN.md).
// A person types a role key on the sign-in card. A robot is in no list of people there, so its browser starts the way
// one does that signed in before: the identity key-verify answers for this pass is stored, and the page checks it itself.
'use strict';

const isPass = key => String(key || '').startsWith('svp_');

// Before the first goto. Returns false when the pass is not accepted.
async function storePass(context, { supabase, anon, pass }) {
  const r = await fetch(supabase + '/functions/v1/key-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anon, Authorization: 'Bearer ' + anon, 'X-Syncview-Key': pass },
    body: JSON.stringify({ surface: 'staff-login' }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.ok !== true || !j.member) return false;
  const { id, name, role, team = null } = j.member;
  await context.addInitScript(v => { try { localStorage.setItem('syncview_staff_identity_v1', v); } catch (e) { /* no storage */ } },
    JSON.stringify({ key: pass, role: j.role, member: { id, name, role, team }, verified_at: new Date().toISOString() }));
  return true;
}

// Open the site and sign in: with a role key on the sign-in card, as the named person; with a pass as above.
async function signIn(page, origin, { key, actor, supabase, anon }) {
  const pass = isPass(key);
  let picked = pass && await storePass(page.context(), { supabase, anon, pass: key });
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  if (!pass) {
    await page.waitForSelector('#staffIdentityMemberBtn', { timeout: 30000 });
    await page.click('#staffIdentityMemberBtn');
    picked = await page.evaluate((who) => {
      const o = [...document.querySelectorAll('.cc-select-option')].find(b => b.textContent.trim() === who);
      if (!o) return false; o.click(); return true;
    }, actor);
    await page.fill('#staffIdentityKey', key);
    await page.click('#staffIdentitySubmit');
  }
  const ok = picked && await page.waitForFunction(() => { const g = document.getElementById('staffGateOverlay'); return !g || g.hidden || getComputedStyle(g).display === 'none'; }, null, { timeout: 30000 }).then(() => true).catch(() => false);
  return { ok, picked };
}

module.exports = { isPass, storePass, signIn };
