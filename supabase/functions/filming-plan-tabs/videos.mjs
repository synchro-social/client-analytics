// The videos written in a filming plan, for Create Post on the calendar ("From the filming plan").
//
// Pure code, no Deno and no network, so test/filming-plan-videos.js runs it under Node. The Docs API answer for one
// tab becomes a list of lines; the lines become videos: the plan's number, a name, and the text an editor needs.
//
// How plans are written (all current plans read on 24 Dec 2026): a video opens with its number and name as a heading
// or in bold ("3. The five minute reset"), then lines such as Hook, Format, Reference, Why and Script. A few write the
// number plain, and then only the labels under it say it is a video. A numbered point inside a script is never one.

export const VIDEO_DOC_FIELDS = (() => {
  const run = "elements(textRun(content,textStyle(bold,italic,strikethrough,link(url))),richLink(richLinkProperties(title,uri)),person(personProperties(name)))";
  const paragraph = `paragraph(${run},paragraphStyle(namedStyleType),bullet(listId,nestingLevel))`;
  const tab = "tabProperties(tabId,title),documentTab(body(content(" + paragraph + `,table(tableRows(tableCells(content(${paragraph}))))))` + ",lists)";
  return `title,tabs(${tab},childTabs(${tab},childTabs(${tab})))`;
})();

export const NAME_MAX = 90;
export const BRIEF_MAX = 12000;

const clean = (v) => String(v == null ? "" : v).replace(/[\u000b\u00a0]/g, " ").trim();
const LABEL = /^(?:optional |first |on[- ]?screen )?(?:hook|format|references?|ref|script|why|question|idea|production|cta|call to action|caption|audience|posts?|title|visuals?|notes?|status|footage|b-?roll|text|on screen|answer begins|setup|location|music|version [a-z0-9]+)\b[^:]{0,60}(?::|$)/i;
const START = /^[^\p{L}\p{N}"“(\[]{0,8}(?:(?:video|reel|script|carousel|clip|post)\s*#?\s*)?(\d{1,3}(?:\.\d(?=[.)\s]))?)\s*(?:[.):]|\s[-–—]\s|$)[^\p{L}\p{N}"“'‘(\[$]*(.*)$/iu;
const RULE = /^[=_*\-–—\s]{4,}$/;

// ---------------------------------------------------------------------------
// The Docs API answer -> lines
// ---------------------------------------------------------------------------

function wrap(text, mark) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return m[2] ? m[1] + mark + m[2] + mark + m[3] : text;
}

const ORDERED = /^(DECIMAL|ZERO_DECIMAL)$/;

export function linesOfDocTab(documentTab) {
  const lines = [];
  const lists = (documentTab && documentTab.lists) || {};
  const counters = new Map();
  const paragraph = (p) => {
    const runs = [];
    for (const e of Array.isArray(p.elements) ? p.elements : []) {
      if (e.textRun) {
        const s = e.textRun.textStyle || {};
        runs.push({ t: String(e.textRun.content || ""), b: !!s.bold, x: !!s.strikethrough, u: clean(s.link && s.link.url) });
      } else if (e.richLink) {
        const r = e.richLink.richLinkProperties || {};
        runs.push({ t: clean(r.title) || clean(r.uri), b: false, x: false, u: clean(r.uri) });
      } else if (e.person) {
        runs.push({ t: clean(e.person.personProperties && e.person.personProperties.name), b: false, x: false, u: "" });
      }
    }
    const style = clean(p.paragraphStyle && p.paragraphStyle.namedStyleType);
    const head = /^HEADING_([1-6])$/.exec(style);
    let list = null;
    if (p.bullet && runs.some((r) => r.t.trim())) {
      const id = clean(p.bullet.listId);
      const level = Number(p.bullet.nestingLevel) || 0;
      const levels = lists[id] && lists[id].listProperties && lists[id].listProperties.nestingLevels;
      const own = (levels && levels[level]) || {};
      const count = counters.get(id) || [];
      count.length = level + 1;
      count[level] = (count[level] || (Number(own.startNumber) || 1) - 1) + 1;
      counters.set(id, count);
      list = { level, ordered: ORDERED.test(clean(own.glyphType)), n: count[level] };
    }
    // Shift and Enter inside a paragraph is a line of its own to the person reading.
    let part = [];
    let first = true;
    const flush = () => { lines.push(lineOf(part, head ? Number(head[1]) : 0, first ? list : null)); part = []; first = false; };
    for (const r of runs) {
      const bits = r.t.replace(/\n$/, "").split("\u000b");
      bits.forEach((t, i) => { if (i) flush(); if (t) part.push({ ...r, t }); });
    }
    flush();
  };
  const walk = (content) => {
    for (const c of Array.isArray(content) ? content : []) {
      if (c.paragraph) paragraph(c.paragraph);
      else if (c.table) for (const row of c.table.tableRows || []) for (const cell of row.tableCells || []) walk(cell.content);
    }
  };
  walk(documentTab && documentTab.body && documentTab.body.content);
  return lines;
}

// One line: `plain` is what is read, `md` is what the editor gets.
export function lineOf(runs, head = 0, list = null) {
  const joined = [];
  for (const r of runs) {
    const last = joined[joined.length - 1];
    if (last && last.b === r.b && last.x === r.x && last.u === r.u) last.t += r.t;
    else joined.push({ ...r });
  }
  const plain = clean(joined.map((r) => r.t).join(""));
  const words = joined.filter((r) => /[\p{L}\p{N}]/u.test(r.t));
  const md = joined.map((r) => {
    let t = r.t.replace(/[\u000b\u00a0]/g, " ");
    if (!t.trim()) return t;
    if (/^https?:/i.test(r.u)) {
      const label = clean(t);
      t = label === r.u || /^https?:/i.test(label) ? r.u : t.replace(label, () => `[${label.replace(/[\[\]]/g, "")}](${r.u.replace(/\)/g, "%29")})`);
    }
    return r.b ? wrap(t, "**") : t;
  }).join("").trim();
  return {
    plain, md, head, list,
    bold: !!words.length && words[0].b,
    // "**3. The reset** (her idea)": the bold part is the name, what follows is a remark about it.
    lead: words.length > 1 && words[0].b && !words[words.length - 1].b
      ? clean(joined.slice(0, joined.findIndex((r) => !r.b && /[\p{L}\p{N}]/u.test(r.t))).map((r) => r.t).join("")) : "",
    struck: !!words.length && words.every((r) => r.x),
  };
}

// ---------------------------------------------------------------------------
// Lines -> videos
// ---------------------------------------------------------------------------

function startOf(line) {
  if (!line.plain) return null;
  if (line.list && line.list.ordered) {
    if (line.list.level) return null;
    return { number: line.list.n, name: line.plain, typed: false };
  }
  if (line.list) return null;
  const m = START.exec(line.plain);
  if (!m) return null;
  const lead = !line.head && line.lead ? START.exec(line.lead) : null;
  if (lead && /\p{L}/u.test(lead[2])) {
    return { number: Number(m[1]), name: lead[2].replace(/[\s([{:–—-]+$/, ""), rest: line.plain.slice(line.lead.replace(/[\s([{]+$/, "").length).trim(), typed: true };
  }
  // A bare number is a title only as a heading or in bold: "## 7".
  if (!m[2] && !line.head && !line.bold) return null;
  return { number: Number(m[1]), name: m[2], typed: true };
}

function isLabel(line) {
  return !!line && LABEL.test(line.plain);
}

export function videosOfLines(lines) {
  const seen = [];
  lines.forEach((line, i) => {
    const start = startOf(line);
    if (start && start.number > 0) seen.push({ ...start, i, line, strong: line.head > 0 || line.bold });
  });
  const next = (i, count) => {
    const out = [];
    for (let j = i + 1; j < lines.length && out.length < count; j++) if (lines[j].plain) out.push(lines[j]);
    return out;
  };
  for (const s of seen) {
    const after = next(s.i, 4);
    const stop = after.findIndex((l) => startOf(l));
    s.labelled = (stop < 0 ? after : after.slice(0, stop)).some(isLabel);
  }
  const strong = seen.filter((s) => s.strong);
  const labelled = seen.filter((s) => s.labelled);
  let picked;
  if (labelled.length && labelled.length * 2 >= strong.length) {
    // The labels show the shape. A bold line without them is a video only when it carries the count on.
    picked = [];
    for (const s of seen) {
      const last = picked.length ? picked[picked.length - 1].number : 0;
      if (s.labelled || (s.strong && s.typed && (s.number === last + 1 || s.number === last + 2))) picked.push(s);
    }
  } else if (strong.length > 1) {
    picked = strong.filter((s) => s.typed);
  } else {
    // Plain numbers and no labels: only a clean run of questions or hooks counts, typed by hand, from 1 up.
    const typed = seen.filter((s) => s.typed);
    picked = typed.length > 2 && typed.every((s, i) => s.number === i + 1) ? typed : [];
  }
  // Where the titles are written out in bold or as headings, a numbered list between them is a list inside a script,
  // also when its last point happens to stand right above the next label.
  const titled = picked.filter((s) => s.typed && s.strong).length;
  if (titled > 2 && titled * 2 > picked.length) picked = picked.filter((s) => s.typed || s.strong);
  // A bold point inside a script ("3. He starts...") repeats a number the plan already used, and the plan then counts on.
  for (let k = 1; k + 1 < picked.length; k++) {
    if (picked[k + 1].number === picked[k - 1].number + 1 && picked.slice(0, k).some((s) => s.number === picked[k].number)) picked.splice(k--, 1);
  }
  const videos = picked.map((s, k) => {
    const end = k + 1 < picked.length ? picked[k + 1].i : lines.length;
    const body = trimmed(lines.slice(s.i + 1, end));
    const brief = briefOf(s.rest ? [lineOf([{ t: s.rest }]), ...body] : body);
    return { number: s.number, name: nameOf(s.name, body), brief, dropped: s.line.struck };
  });
  return once(videos.filter((v) => !v.dropped).map(({ dropped: _dropped, ...v }) => v));
}

// A plan that lists the same video more than once (an overview, then the full text) shows it once, with the most text.
function once(videos) {
  const out = [];
  const at = new Map();
  for (const v of videos) {
    const key = v.number + " " + v.name.toLowerCase();
    if (!at.has(key)) { at.set(key, out.length); out.push(v); continue; }
    if (v.brief.length > out[at.get(key)].brief.length) out[at.get(key)] = v;
  }
  return out;
}

// The heading of the next part of the plan ("For patients") sits at the end of this video's lines: not its text.
function trimmed(body) {
  let end = body.length;
  while (end) {
    const line = body[end - 1];
    const heading = line.head > 0 || (/^\*\*[^*]+\*\*$/.test(line.md) && line.plain.length < 80);
    if (!line.plain || RULE.test(line.plain) || (heading && !isLabel(line) && !/[.!?…”"]$/.test(line.plain))) end--;
    else break;
  }
  return body.slice(0, end);
}

function tidyName(value) {
  return clean(value)
    .replace(/\p{Extended_Pictographic}\ufe0f?/gu, "")
    .replace(/^\s*(?:hook|title|reel title)\s*(?::\s*|$)/i, "")
    .replace(/\s+[-–—]\s*approved\s*$/i, "")
    .replace(/\s*\(\d+(?:\.\d+)?\s*\/\s*10\)\s*$/, "")
    .replace(/\s+/g, " ").trim()
    .replace(/^["“‘']([^"“”‘’]*)["”’']$/, "$1").trim();
}

function shorter(name) {
  if (name.length <= NAME_MAX) return name;
  const sentence = /^.{20,89}?[.!?](?=\s)/.exec(name);
  if (sentence) return sentence[0].replace(/\.$/, "");
  return name.slice(0, NAME_MAX).replace(/\s+\S*$/, "").replace(/[,;:–—-]+$/, "") + "…";
}

function nameOf(written, body) {
  const own = tidyName(written);
  if (/[\p{L}\p{N}]/u.test(own)) return shorter(own);
  const full = body.filter((l) => l.plain && !RULE.test(l.plain));
  const hook = full.find((l) => /^hook\b[^:]*:\s*\S/i.test(l.plain));
  const first = full.find((l) => !isLabel(l));
  const from = first && first.bold && full.indexOf(first) === 0 ? first.plain
    : hook ? hook.plain.replace(/^hook\b[^:]*:\s*/i, "") : first ? first.plain : "";
  return shorter(tidyName(from));
}

// Everything under the video but why it was chosen: that part is for the client and the account manager.
function briefOf(body) {
  const out = [];
  for (const line of body) {
    if (/^why\b[^:]{0,20}:/i.test(line.plain) || RULE.test(line.plain)) continue;
    if (!line.md) { if (out.length && out[out.length - 1]) out.push(""); continue; }
    out.push((line.list ? "  ".repeat(line.list.level) + (line.list.ordered ? line.list.n + ". " : "- ") : "") + line.md);
    if (!line.list) out.push("");
  }
  const text = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length <= BRIEF_MAX) return text;
  return text.slice(0, BRIEF_MAX).replace(/\n[^\n]*$/, "") + "\n\nThe rest is in the filming plan.";
}

// ---------------------------------------------------------------------------
// The whole Doc
// ---------------------------------------------------------------------------

export function planVideos(docId, googleDoc) {
  const tabs = [];
  const walk = (list, parent) => {
    for (const t of Array.isArray(list) ? list : []) {
      const p = (t && t.tabProperties) || {};
      const title = clean(p.title);
      const id = clean(p.tabId);
      const videos = videosOfLines(linesOfDocTab(t && t.documentTab));
      if (id) tabs.push({ id, title: [parent, title].filter(Boolean).join(", "), url: `https://docs.google.com/document/d/${docId}/edit?tab=${id}`, videos });
      walk(t && t.childTabs, title);
    }
  };
  walk(googleDoc && googleDoc.tabs, "");
  return tabs;
}
