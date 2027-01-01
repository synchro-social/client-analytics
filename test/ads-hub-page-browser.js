'use strict';
require('./helpers/closed-browser');
/*
 * Ads section of the Hub page (/hub, admin only), run in Chromium with made-up numbers.
 *
 * The real hub/ folder is served locally (test/helpers/hub-page-harness.js), signed in as a made-up admin,
 * and the page's network calls are answered with fake replies. No hosted credentials, no live data. It checks:
 *   1. Insights tiles for last Monday to Sunday equal the sums of the fake days,
 *      and the % change against the week before is coloured good or bad by
 *      meaning (a cost going down is good);
 *   2. an ad with no results shows a dash, never NaN or Infinity;
 *   3. the Read stamp is plain when fresh, red "stale" after 12 hours and "not yet"
 *      with no good refresh; a failed refresh shows its notice;
 *   4. Day / Week / Month on the Dashboard, the Analysis table (sort, ranges,
 *      total row equals the sum, drawer) and the Ads page (paused ads, Fatigue);
 *   5. a refused key shows the admin-only message, and the page fits a phone;
 *   6. while the numbers are on their way it shows grey bars, not the word Loading.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, openHub } = require('./helpers/hub-page-harness');
let BASE = '';

let checks = 0;
function ok(cond, label) { assert.ok(cond, label); checks++; console.log('  ok  ' + label); }

// ---- made-up data, dates counted back from today ----
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const today = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
const weekStart = s => { const d = new Date(s + 'T00:00:00Z'); return addDays(s, -((d.getUTCDay() + 6) % 7)); };
const lastMon = addDays(weekStart(today), -7), prevMon = addDays(lastMon, -7);

const entities = {
  campaigns: [
    { id: 'C1', name: 'Test campaign one', effective_status: 'ACTIVE', created_time: '2026-01-02T00:00:00+0000', result_label: 'Test results' },
    { id: 'C2', name: 'Test campaign two', effective_status: 'PAUSED', created_time: '2026-01-01T00:00:00+0000', result_label: 'Test results' },
  ],
  adsets: [
    { id: 'S1', name: 'Test ad set A', campaign_id: 'C1' },
    { id: 'S2', name: 'Test ad set B', campaign_id: 'C2' },
  ],
  ads: [
    { id: 'A1', name: 'Test video ad', campaign_id: 'C1', adset_id: 'S1', effective_status: 'ACTIVE', created_time: '2026-01-03T00:00:00+0000', thumb: null, frequency_7d: 3.4 },
    { id: 'A2', name: 'Test static ad', campaign_id: 'C1', adset_id: 'S1', effective_status: 'ACTIVE', created_time: '2026-01-02T00:00:00+0000', thumb: null, frequency_7d: 1.2 },
    { id: 'A4', name: 'Test orphan ad', campaign_id: 'C9', adset_id: 'S9', effective_status: 'ARCHIVED', created_time: '2025-12-01T00:00:00+0000', thumb: null, frequency_7d: null },
    { id: 'A3', name: 'Test paused ad', campaign_id: 'C2', adset_id: 'S2', effective_status: 'PAUSED', created_time: '2026-01-01T00:00:00+0000', thumb: null, frequency_7d: null },
  ],
};
const daily = [];
function day(date, ad, set, camp, spend, imp, clicks, results) {
  daily.push({ date, campaign_id: camp, adset_id: set, ad_id: ad, spend, impressions: imp, reach: Math.round(imp * 0.6), link_clicks: clicks, results, landing_page_views: Math.round(clicks * 0.8), video_plays: imp, thruplays: Math.round(imp * 0.1) });
}
// last week: A1 spends 10 a day, 2 results in total; A2 spends 5 a day with no results
for (let i = 0; i < 7; i++) {
  day(addDays(lastMon, i), 'A1', 'S1', 'C1', 10, 1000, 20 - 2 * i, i < 2 ? 1 : 0);
  day(addDays(lastMon, i), 'A2', 'S1', 'C1', 5, 500, 5, 0);
  // the week before: A1 spent 20 a day for 1 result
  day(addDays(prevMon, i), 'A1', 'S1', 'C1', 20, 1000, 10, i === 0 ? 1 : 0);
  day(addDays(prevMon, i), 'A3', 'S2', 'C2', 3, 300, 3, 0);
}
// the last five days of A1 show a falling click rate
const LAST_WEEK_SPEND = 7 * 15, PREV_WEEK_SPEND = 7 * 23;

const weekly = {
  weeks: [prevMon, lastMon],
  account: { reach: [2000, 3000], spend: [PREV_WEEK_SPEND, LAST_WEEK_SPEND] },
  campaigns: { C1: { [prevMon]: 1800, [lastMon]: 3000 }, C2: { [prevMon]: 200 } },
};
function reply(overrides) {
  return Object.assign({
    ok: true,
    meta: { generated_at: new Date(Date.now() - 3600e3).toISOString(), source: 'test', date_from: prevMon, date_to: today, currency: 'USD', refresh_failed: false, refresh_error: null },
    daily, entities, weekly,
  }, overrides || {});
}

async function open(browser, opts) {
  const h = await openHub(browser, BASE, Object.assign({ reader: 'ads-hub-read' }, opts), reply);
  await h.page.goto(BASE + '/hub/#ads/insights');
  await h.page.waitForSelector('.ah-main h1, .ah-main .err, .ah-gate', { timeout: 5000 });
  return h;
}
const text = (page, sel) => page.locator(sel).first().innerText();

(async () => {
  const hubServer = await serve(); BASE = hubServer.base;
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    // ---- Back, Forward and a typed address stay inside the Hub ----
    {
      const { ctx, page } = await open(browser, {});
      const at = () => page.evaluate(() => document.title + ' ' + location.hash + ' ' + [...document.querySelectorAll('.ah-nav.on')].map(b => b.dataset.id));
      const lands = async (label, id) => { await page.waitForTimeout(250); const now = await at(); ok(new RegExp('^' + label + ' .*#ads/' + id + ' ' + id + '$', 'i').test(now), label + ': title, address and menu agree (' + now + ')'); };
      await page.click('.ah-nav[data-id="dashboard"]'); await page.click('.ah-nav[data-id="analysis"]'); await page.click('.ah-nav[data-id="analysis"]');
      await page.goBack(); await lands('Dashboard', 'dashboard');
      await page.goBack(); await lands('Insights', 'insights');
      await page.goForward(); await lands('Dashboard', 'dashboard');
      await page.evaluate(() => { location.hash = '#ads/analysis'; }); await lands('Analysis', 'analysis');
      await ctx.close();
    }
    // ---- the first day of a month: nothing is full yet ----
    {
      const { ctx, page } = await open(browser, {});
      await page.clock.setFixedTime(new Date('2027-01-01T12:00:00'));
      await page.selectOption('#ahPeriod', 'this_month');
      const first = await page.locator('.ah-main').innerText();
      ok(first.includes('This month so far, Jan 1') && !first.includes('Jan 1 to 1'), 'one day reads as one day');
      ok(!(await page.locator('.ah-main .tile .pill.bad, .ah-main .tile .pill.good').count()), 'a day with nothing in it yet is not compared with a full one');
      await page.clock.setFixedTime(new Date('2027-03-31T12:00:00'));   // February is shorter than the March days so far
      await page.selectOption('#ahPeriod', 'last_7'); await page.selectOption('#ahPeriod', 'this_month');
      ok((await page.locator('.ah-main .pnote').innerText()).includes('compare with Feb 1 to Feb 28'), 'the earlier period stops at the end of the earlier month');
      await page.clock.setFixedTime(new Date('2027-01-01T12:00:00'));
      await page.selectOption('#ahPeriod', 'all');
      await page.click('.ah-nav[data-id="dashboard"]');
      await page.selectOption('#ahPeriod', 'all');
      await page.click('[data-act="gran"][data-g="month"]');
      ok(/[A-Z][a-z]{2} \u2019\d\d/.test(await page.locator('.ah-main').innerText() + await page.locator('.ah-main').innerHTML()), 'a month in a chart cannot be read as a day');
      await ctx.close();
    }
    // ---- 1 and 2: Insights ----
    {
      const { ctx, page, errors, state } = await open(browser, {});
      if (process.env.AH_SHOTS) await page.screenshot({ path: process.env.AH_SHOTS + '/insights.png', fullPage: true });
      const body = await page.locator('.ah-main').innerText();
      ok(/INSIGHTS/i.test(body), 'Insights is the first page');
      const tiles = await page.locator('.tile').allInnerTexts();
      const tile = name => tiles.find(t => t.startsWith(name)) || '';
      ok(tile('Spend').includes('$' + LAST_WEEK_SPEND.toFixed(2)), 'Spend tile is the sum of last week (' + LAST_WEEK_SPEND + ')');
      ok(tile('Link clicks').includes('133'), 'Link clicks tile is the sum of last week');
      ok(tile('Results').startsWith('Results') && /\b2\b/.test(tile('Results')), 'Results tile counts the 2 results');
      ok(tile('Reach').includes('3,000'), 'Reach comes from the weekly reach list, not from adding days');
      const spendPill = await page.locator('.tile', { hasText: 'Spend' }).first().locator('.pill').getAttribute('class');
      ok(/\bgood\b/.test(spendPill), 'Spend fell week on week, so its pill is good (green)');
      const cprPill = await page.locator('.tile', { hasText: 'Cost per result' }).first().locator('.pill').getAttribute('class');
      ok(/\bgood\b/.test(cprPill), 'Cost per result fell, so its pill is good');
      const ctrPill = await page.locator('.tile', { hasText: 'CTR' }).first().locator('.pill').getAttribute('class');
      ok(/\bgood\b/.test(ctrPill), 'CTR rose, so its pill is good');
      const all = await page.locator('.ah').innerText();
      ok(!/NaN|Infinity|undefined/.test(all), 'no NaN, Infinity or undefined anywhere on Insights');
      ok(await page.locator('.top-ad', { hasText: 'Test static ad' }).count() === 1, 'Top ads lists the ad with no results');
      ok((await page.locator('.top-ad', { hasText: 'Test static ad' }).innerText()).includes('No results'), 'the ad with no results says No results');
      ok(!(await page.locator('.ah-main .stale').count()), 'a one hour old read is not marked stale');
      ok(/Read /.test(await text(page, '.stamp')), 'the Read stamp is shown');
      ok(errors.length === 0, 'no page errors: ' + errors.join('; '));
      ok(!/doctor|booked call/i.test(all), 'no business specific wording on the page');
      state.fail = true; await page.locator('.ah-nav.on').click();
      await page.waitForSelector('.ah-notice', { timeout: 3000 });
      ok((await text(page, '.ah-notice')).includes('Could not reload'), 'a failed reload keeps the old numbers and says so');
      ok(await page.locator('.tile').count() > 0, 'old numbers stay after a failed reload');
      state.fail = false; await page.locator('.ah-nav.on').click();
      await page.waitForSelector('.tile');
      // period picker: wider windows add up, reach is averaged over full weeks
      ok(await page.locator('#ahPeriod').inputValue() === 'last_week', 'Insights opens on last week');
      await page.locator('#ahPeriod').selectOption('last_28');
      const t28 = await page.locator('.tile').allInnerTexts();
      ok((t28.find(t => t.startsWith('Spend')) || '').includes('$' + (LAST_WEEK_SPEND + PREV_WEEK_SPEND).toFixed(2)), 'Last 28 days adds up both weeks of spend');
      ok(/Reach per week[\s\S]*2,500/.test(t28.find(t => t.startsWith('Reach')) || ''), 'a multi week period shows the average weekly reach, never a sum of reach');
      ok(await page.locator('.ctrl .toggle button', { hasText: 'Week' }).count() === 1, 'the chart can be cut by day, week or month');
      await page.locator('#ahPeriod').selectOption('this_week');
      ok(!/NaN|Infinity|undefined/.test(await page.locator('.ah').innerText()), 'this week so far has no NaN');
      await page.locator('#ahPeriod').selectOption('all');
      // campaign chip
      await page.locator('.chip', { hasText: 'Test campaign two' }).click();
      await page.locator('#ahPeriod').selectOption('last_week');
      ok((await page.locator('.ah-main').innerText()).includes('No ad spent money in this period'), 'a campaign that did not spend in the period shows the empty note');
      ok(!/NaN|Infinity/.test(await page.locator('.ah').innerText()), 'empty campaign has no NaN or Infinity');
      await ctx.close();
    }
    // ---- 3: stamp states ----
    {
      const old = await open(browser, { body: reply({ meta: { generated_at: new Date(Date.now() - 20 * 3600e3).toISOString(), refresh_failed: false } }) });
      ok(await old.page.locator('.stamp .stale').count() === 1, 'a 20 hour old read is marked stale');
      await old.ctx.close();
      const none = await open(browser, { body: reply({ meta: { generated_at: null, refresh_failed: false } }) });
      ok(/not yet/.test(await text(none.page, '.stamp')), 'no good refresh shows "not yet"');
      await none.ctx.close();
      const failed = await open(browser, { body: reply({ meta: { generated_at: new Date().toISOString(), refresh_failed: true, refresh_error: 'TOKEN_EXPIRED' } }) });
      ok((await failed.page.locator('.ah-notice').first().innerText()).includes('last refresh failed'), 'a failed refresh shows its notice');
      ok((await failed.page.locator('.tile').count()) > 0, 'old data still shows after a failed refresh');
      await failed.ctx.close();
      const mixed = await open(browser, { body: reply({ entities: Object.assign({}, entities, { campaigns: entities.campaigns.map(c => c.id === 'C2' ? Object.assign({}, c, { result_label: 'Other results' }) : c) }) }) });
      await mixed.page.locator('.ah-nav', { hasText: 'Analysis' }).click();
      await mixed.page.locator('[data-act="level"][data-id="campaign"]').click();
      const totals = await mixed.page.locator('tr.tot td').allInnerTexts();
      ok(totals[totals.length - 1].trim() === '–' && totals[totals.length - 2].trim() === '–', 'two kinds of result are never added into one total');
      ok((await mixed.page.locator('tr.row').first().innerText()).includes('results'), 'each row names its kind of result when the kinds differ');
      await mixed.ctx.close();
      const empty = await open(browser, { body: reply({ daily: [], weekly: { weeks: [], account: { reach: [], spend: [] }, campaigns: {} } }) });
      ok(/No ad data has been loaded yet/.test(await empty.page.locator('.ah').innerText()), 'an empty database shows a clear note');
      ok(!/NaN|Infinity/.test(await empty.page.locator('.ah').innerText()), 'empty data has no NaN or Infinity');
      ok(empty.errors.length === 0, 'empty data causes no page errors: ' + empty.errors.join('; '));
      await empty.ctx.close();
    }
    // ---- 4: other pages ----
    {
      const { ctx, page, errors } = await open(browser, {});
      await page.locator('.ah-nav', { hasText: 'Dashboard' }).click();
      ok((await page.locator('.dcard').count()) === 8, 'Dashboard has eight cards, the metrics that matter');
      await page.locator('.ctrl .toggle button', { hasText: 'Day' }).click();
      ok((await text(page, '.dcard .card-h')).toLowerCase().includes('spend by day'), 'the one Day toggle changes the cards');
      ok(await page.locator('.dcard .toggle').count() === 0, 'there is one toggle for the page, not one per card');
      await page.locator('.dcard', { hasText: 'Spend by' }).first().locator('.info').click();
      ok(await page.locator('.tip').count() === 1, 'the i icon opens the plain words explanation');
      ok((await page.locator('.dcard', { hasText: 'Reach by' }).first().locator('.card-h').innerText()).toLowerCase().includes('by week'), 'Reach stays by week even when Day is chosen');
      await page.locator('.ah-nav', { hasText: 'Analysis' }).click();
      await page.locator('[data-act="level"][data-id="ad"]').click();
      ok(await page.locator('tr.row').count() === 3, 'Analysis lists the three ads');
      ok(await page.locator('th', { hasText: /Reach|Freq/ }).count() === 0, 'no summed-up Reach or Freq column in Analysis');
      const totalCell = await page.locator('tr.tot td').nth(2).innerText();
      const rowSpend = (await page.locator('tr.row').evaluateAll(rs => rs.map(r => r.children[2].innerText))).map(v => +v.replace(/[$,]/g, '')).reduce((a, b) => a + b, 0);
      ok(Math.abs(+totalCell.replace(/[$,]/g, '') - rowSpend) < 0.01, 'the total row equals the sum of the rows');
      await page.locator('th', { hasText: 'Name' }).click();
      ok((await page.locator('tr.row').first().innerText()).startsWith('Test paused ad'), 'sorting by name puts A before Z');
      await page.locator('#ahPeriod').selectOption('last_7');
      ok(await page.locator('tr.row').count() >= 1, '7 day range still lists ads');
      await page.locator('#ahPeriod').selectOption('custom');
      ok(await page.locator('#ahDfrom').count() === 1, 'custom range shows date pickers');
      await page.locator('#ahPeriod').selectOption('last_90');
      await page.locator('tr.row').first().click();
      ok(await page.locator('.ah-drawer .panel').count() === 1 && await page.locator('.ah-drawer svg.chart').count() >= 1, 'clicking a row opens the drawer with a trend chart');
      await page.keyboard.press('Escape');
      ok(await page.locator('.ah-drawer .panel').count() === 0, 'Escape closes the drawer');
      await page.locator('.ah-nav', { hasText: 'Ads' }).click();
      ok(await page.locator('.adcard').count() === 3, 'Ads page hides the ad that never ran');
      await page.locator('[data-act="never"]').click();
      ok(await page.locator('.adcard').count() === 4, 'the Show button brings back the ad that never ran, even one whose ad set is missing from the lists');
      ok(await page.locator('.adcard', { hasText: 'Test orphan ad' }).count() === 1 && !(await page.locator('.ah-main .err').count()), 'an ad with an unknown ad set and campaign still draws');
      ok((await page.locator('.adcard', { hasText: 'Test paused ad' }).innerText()).includes('Paused'), 'the paused ad says Paused');
      ok(await page.locator('.adcard', { hasText: 'Test video ad' }).locator('.tag').count() === 1, 'the tired ad is tagged Fatigue');
      ok(await page.locator('.adcard', { hasText: 'Test static ad' }).locator('.tag').count() === 0, 'a healthy ad is not tagged');
      await page.locator('#ahSort').selectOption('spend');
      ok(await page.locator('.adcard').count() === 4, 'sorting the Ads page keeps every card');
      await page.locator('#ahSort').selectOption('cpr');
      ok(await page.locator('.adcard').count() === 4, 'Lowest cost per result keeps the ads with no result yet, after the ones with a cost');
      ok((await page.locator('.adcard').first().innerText()).includes('Test video ad'), 'and the ad with a cost per result comes first');
      await page.locator('[data-act="astatus"][data-id="paused"]').click();
      ok(await page.locator('.adcard').count() === 2, 'the Paused filter shows the paused and archived ads');
      ok(errors.length === 0, 'no page errors across pages: ' + errors.join('; '));
      await ctx.close();
    }
    // ---- 5: refused key and phone width ----
    {
      const r = await open(browser, { status: 403, body: { ok: false, error: 'forbidden' } });
      ok((await text(r.page, '.ah-main .err')).includes('admin keys only'), 'a non-admin key gets the admin only message');
      ok(await r.page.locator('.tile').count() === 0, 'a refused key shows no numbers');
      await r.ctx.close();
      const ph = await open(browser, { viewport: { width: 390, height: 800 } });
      for (const name of ['Insights', 'Dashboard', 'Analysis', 'Ads']) {
        await ph.page.locator('.ah-nav', { hasText: name }).click();
        const overflow = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        ok(overflow <= 1, 'phone width: ' + name + ' has no sideways page scroll (' + overflow + 'px)');
      }
      if (process.env.AH_SHOTS) await ph.page.screenshot({ path: process.env.AH_SHOTS + '/phone-ads.png', fullPage: true });
      await ph.ctx.close();
    }
    {
      const w = await openHub(browser, BASE, { reader: 'ads-hub-read' }, () => ({ ok: true }));
      await w.page.route(/functions\/v1\/(ads|projects)-hub-read/, () => {});   // never answers: what the wait looks like
      for (const section of ['ads', 'projects']) {
        await w.page.goto(BASE + '/hub/#' + section);
        await w.page.locator('.ah-main .ah-skel').waitFor();
        ok(!/loading/i.test(await w.page.locator('#hubRoot').innerText()), 'waiting for ' + section + ': grey bars, never the word Loading');
      }
      await w.ctx.close();
    }
  } finally {
    await browser.close();
    hubServer.server.close();
  }
  console.log('PASS ads-hub-page-browser: ' + checks + ' checks');
})().catch(e => { console.error('FAIL ads-hub-page-browser:', e && e.stack || e); process.exit(1); });
