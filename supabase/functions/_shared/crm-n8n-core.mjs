// Is our copy of the n8n wording (crm_n8n_sequences) still today's? Reading only: this asks n8n when each
// automation was last changed and compares that with the day its wording was copied. It never writes to n8n.
// docs/features/CRM_LEADS.md, "n8n automations as sequences".

const INSTANT = 'cM3G9REliKpwicnR', RECOVERY = 'nQ4vnZ8bmG3E3Lor', ROUTER = 'xoPqojySDriQ8Mzh', HANDLER = 'ghpbQQJizAnR6p2b', NICHES = 'WnBHfv8AZQtvKE7D',
  EXPERTS_FORM = 'wul7vHEPSmZqhkoC', EXPERTS_BOOKED = 'uoy85AtPwqjLR3A5';
/* The n8n automations that hold the wording of each copied one, by the start of its key; the longest start wins. */
export const N8N_WORKFLOWS = {
  after_form: [INSTANT], after_form_experts_page: [EXPERTS_FORM],
  didnt_book: [RECOVERY], left_early: [RECOVERY],
  booked_confirmation: [HANDLER], booked_ai: [ROUTER], booked_niches: [NICHES], booked_experts_page: [EXPERTS_BOOKED],
  before_call_doctors: [NICHES], before_call_relationships: [NICHES], before_call_spiritual: [NICHES],
  before_call_educators: ['lU5RlPUBsmlMsFSf'], before_call_experts: ['lU5RlPUBsmlMsFSf'], before_call_experts_page: [EXPERTS_BOOKED],
  before_call_consult: ['310kO3OnG1yytE2D'], before_call_ai: ['GaYgLJy8NCPUUfw5'],
  after_call_ai: ['XM70AtHSrsCsfd3k'], after_sign_contract: ['K8eriMC5r8sudLDB'], after_sign_onboarding: ['I6EES5l97h2fCims', 'z9Rt1Np00nfvFe6J'],
};
export function workflowsFor(key) {
  const start = Object.keys(N8N_WORKFLOWS).filter((p) => key === p || key.startsWith(p + '_')).sort((a, b) => b.length - a.length)[0];
  return start ? N8N_WORKFLOWS[start] : [];
}

/** When n8n last saved each automation: { id: time }. An automation that could not be read is left out. */
export async function readChangedAt(ids, { fetchImpl = fetch, base, key, timeoutMs = 6000 }) {
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const r = await fetchImpl(base + '/api/v1/workflows/' + id, { method: 'GET', headers: { 'X-N8N-API-KEY': key, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
      const w = r.ok ? await r.json() : null;
      if (w && !isNaN(Date.parse(w.updatedAt))) out[id] = w.updatedAt;
    } catch { /* left out: the page says it could not check */ }
  }));
  return out;
}

/** Which copied automations n8n has changed after their wording was copied: { changed: { key: time }, unread: [key] }. */
export function changedSince(rows, changedAt) {
  const changed = {}, unread = [];
  for (const r of rows) {
    const ids = workflowsFor(r.key), times = ids.map((id) => changedAt[id]).filter(Boolean).sort();
    if (!ids.length || times.length < ids.length) unread.push(r.key);
    const last = times[times.length - 1];
    if (last && Date.parse(last) > Date.parse(r.synced_at)) changed[r.key] = last;
  }
  return { changed, unread };
}
