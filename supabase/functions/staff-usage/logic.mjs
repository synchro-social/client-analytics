// staff-usage: pure shaping of what the page sends, separate from Deno so Node tests can drive it.
// Only fixed-shape words, a time and a number get through; anything else is dropped, never stored.
export const MAX_EVENTS = 40;
export const MAX_BODY = 16384;
const WORD = /^[a-z0-9][a-z0-9 -]{0,39}$/;
const word = (v) => { const s = String(v ?? '').trim().toLowerCase(); return WORD.test(s) ? s : null; };
const PARTS = ['video', 'graphic', 'caption', 'title'];

export function keyFitsMember(keyRole, memberRole) {
  if (keyRole === 'admin' || keyRole === 'smm') return memberRole === keyRole;
  return keyRole === 'creative' && (memberRole === 'editor' || memberRole === 'designer');
}

// The page's own clock is used only when it is close to ours (a queued row is seconds old).
export function eventTime(value, now) {
  const at = Date.parse(String(value ?? ''));
  return Number.isFinite(at) && at <= now + 60e3 && at >= now - 3600e3 ? new Date(at).toISOString() : new Date(now).toISOString();
}

export function shapeEvents(body, member, now = Date.now()) {
  const list = Array.isArray(body?.events) ? body.events.slice(0, MAX_EVENTS) : [];
  const device = body?.device === 'phone' ? 'phone' : 'computer';
  const rows = [];
  for (const e of list) {
    const page = word(e?.page);
    if (!page) continue;
    const row = { at: eventTime(e.at, now), member_id: member.id, member_name: member.name, member_role: member.role, device,
      kind: e.kind, page, tab: word(e.tab), load_ms: null, first_load: null, decision: null, part: null };
    if (e.kind === 'open') {
      row.first_load = e.first === true;
      row.load_ms = Number.isInteger(e.ms) && e.ms >= 0 && e.ms <= 60000 ? e.ms : null;
    } else if (e.kind === 'decision' && (e.decision === 'approve' || e.decision === 'changes')) {
      row.decision = e.decision;
      row.part = PARTS.includes(e.part) ? e.part : null;
    } else continue;
    rows.push(row);
  }
  return rows;
}
