// studio_action "vidiq": the team's shared vidIQ research (topics, titles, hooks, channel and
// video numbers) through vidIQ's MCP server at https://mcp.vidiq.com/mcp, using ONE read-only
// API key kept as the function secret VIDIQ_API_KEY. Plain JavaScript with every outside part
// passed in, so a unit test runs it (test/higgsfield-vidiq.js).
//
// Money: vidIQ charges credits from the owner's monthly allowance, not dollars. Each call is a
// row in hf_generations (model vidiq/<tool>, est_cost_usd 0, params.credits = the estimate), and a
// monthly credit cap (VIDIQ_MONTHLY_CREDIT_CAP, default 1500) is checked before every call.

export const ENDPOINT = "https://mcp.vidiq.com/mcp";
export const ROW_PREFIX = "vidiq/";
export const DEFAULT_CAP = 1500;
export const NO_KEY_TEXT = "vidIQ is not switched on yet: the account owner needs to add the vidIQ key.";
// vidIQ's own price list (support article "Features & Credits by Plan", read 2026-12-04):
// free tools 0, research and analytics 5, short-form video analysis 10, Video Watch 25.
const FREE = /(^|_)(balance|credits?|channels?_list|list_channels|job_status|status|tools?)(_|$)/i;
const WRITES = /(^|_)(update|create|edit|publish|delete|upload|post|schedule|generate|clip|clips|thumbnail)(_|$)/i;

export function vidiqKey(env) { return (env("VIDIQ_API_KEY") || "").trim(); }

export function creditCap(env) {
  const raw = (env("VIDIQ_MONTHLY_CREDIT_CAP") || String(DEFAULT_CAP)).trim();
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

export function isWrite(tool) { return WRITES.test(tool); }

export function creditsFor(tool) {
  if (FREE.test(tool)) return 0;
  if (/watch/i.test(tool)) return 25;
  if (/short|reel|tiktok/i.test(tool)) return 10;
  return 5;
}

async function readRpc(res) {
  const type = res.headers.get("content-type") || "";
  const text = await res.text();
  if (/text\/event-stream/.test(type)) {
    const datas = text.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean);
    for (const x of datas.reverse()) { try { const j = JSON.parse(x); if (j.result || j.error) return j; } catch { /* next */ } }
    return {};
  }
  try { return JSON.parse(text); } catch { return {}; }
}

// A short MCP conversation: initialize, then one request. vidIQ may or may not hand out a session id.
async function rpc(d, key, method, params) {
  const headers = { "Authorization": "Bearer " + key, "Content-Type": "application/json", "Accept": "application/json, text/event-stream" };
  const post = (body, extra = {}) => d.fetch(ENDPOINT, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body), signal: d.timeout ? d.timeout(90 * 1000) : undefined });
  const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "syncmate", version: "1" } } });
  if (init.status === 401 || init.status === 403) return { denied: init.status };
  if (!init.ok) return { http: init.status };
  await readRpc(init);
  const sid = init.headers.get("mcp-session-id");
  const extra = sid ? { "Mcp-Session-Id": sid } : {};
  await post({ jsonrpc: "2.0", method: "notifications/initialized" }, extra).then((r) => r.text?.()).catch(() => {});
  const res = await post({ jsonrpc: "2.0", id: 2, method, params }, extra);
  if (res.status === 401 || res.status === 403) return { denied: res.status };
  if (res.status === 429) return { busy: true };
  if (!res.ok) return { http: res.status };
  return { body: await readRpc(res) };
}

const text = (out) => (out?.result?.content || []).map((c) => c.text || "").join("\n").trim();

// d: { env(name), fetch, timeout(ms), author, creditsUsed(): Promise<number>, log({member,tool,prompt,params,credits,status,error}): Promise<void> }
export async function vidiq(d, args) {
  const key = vidiqKey(d.env);
  if (!key) return NO_KEY_TEXT;
  const tool = String(args.tool || "").trim();
  let params = args.arguments ?? args.params ?? {};
  if (typeof params === "string") { try { params = JSON.parse(params); } catch { return "arguments must be a JSON object, for example {\"query\": \"morning routine\"}."; } }
  if (!params || typeof params !== "object" || Array.isArray(params)) return "arguments must be a JSON object.";

  if (!tool || /^(list|tools?)$/i.test(tool)) {
    const r = await rpc(d, key, "tools/list", {});
    const bad = failText(r);
    if (bad) return bad;
    const tools = r.body?.result?.tools || [];
    if (!tools.length) return "vidIQ answered but listed no tools.";
    return "vidIQ tools (read only; call one with tool and arguments). Credits are estimates; free ones cost nothing:\n" + tools.map((t) =>
      `- ${t.name} (about ${creditsFor(t.name)} credits)${isWrite(t.name) ? " [not allowed here]" : ""}: ${String(t.description || "").replace(/\s+/g, " ").slice(0, 220)}\n  inputs: ${JSON.stringify(t.inputSchema?.properties ? Object.keys(t.inputSchema.properties) : [])}`).join("\n");
  }

  if (isWrite(tool)) return `${tool} changes or makes things on vidIQ, so it is not allowed here. SyncMate's vidIQ is read only research.`;
  const cost = creditsFor(tool);
  const cap = creditCap(d.env);
  if (cap === null) return "The vidIQ credit cap setting (VIDIQ_MONTHLY_CREDIT_CAP) is not a whole number, so nothing can be asked. Ask the account owner.";
  const used = await d.creditsUsed();
  if (used + cost > cap) return `Refused: the team's vidIQ credits for this month are ${cap} and ${used} are used. Ask the account owner.`;

  const meta = { tool, credits: cost, client: args.client ? String(args.client).slice(0, 80) : undefined };
  const r = await rpc(d, key, "tools/call", { name: tool, arguments: params });
  const bad = failText(r);
  if (bad) { await d.log({ member: d.author, tool, prompt: JSON.stringify(params).slice(0, 500), params: meta, credits: 0, status: "failed", error: bad.slice(0, 300) }); return bad; }
  const out = r.body;
  if (out.error) {
    const msg = String(out.error.message || "no reason given").slice(0, 300);
    await d.log({ member: d.author, tool, prompt: JSON.stringify(params).slice(0, 500), params: meta, credits: 0, status: "failed", error: msg });
    return `vidIQ said no: ${msg}`;
  }
  const answer = text(out);
  const failed = out.result?.isError === true;
  await d.log({ member: d.author, tool, prompt: JSON.stringify(params).slice(0, 500), params: meta, credits: failed ? 0 : cost, status: failed ? "failed" : "completed", error: failed ? answer.slice(0, 300) : null });
  if (failed) return `vidIQ could not do that: ${answer.slice(0, 500)}`;
  return `${answer || "vidIQ answered with no text."}\n\n(vidIQ ${tool}, about ${cost} credits. Team vidIQ credits this month: ${used + cost} of ${cap}.)`;
}

function failText(r) {
  if (r.denied) return "vidIQ refused the team key (" + r.denied + "). The account owner needs to check or replace the vidIQ key.";
  if (r.busy) return "vidIQ says it is being asked too often. Try again in a minute.";
  if (r.http) return `vidIQ did not answer properly (error ${r.http}). Try again in a few minutes.`;
  return "";
}
