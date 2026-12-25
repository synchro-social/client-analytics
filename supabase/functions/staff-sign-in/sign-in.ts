// What the sign-in function does, apart from the web request and the database (index.ts has both).

import { newStaffPass, resolveStaffPass, roleForStaffMember, staffPassHash } from "../_shared/staff-pass.ts";
import type { StaffPassMember, StaffPassResult } from "../_shared/staff-pass.ts";
import type { GoogleResult } from "./google.ts";

// Kept equal to key-verify's: the end moves on each time the person opens SyncView.
export const SESSION_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_CODES = 5;

export type Settings = { mode: "off" | "preview" | "on"; client_id: string; member_ids: string[] };
export type Login = { member_id: string; google_sub: string | null; member: StaffPassMember | null };
export type PassRow = {
  member_id: string;
  kind: "session" | "code";
  token_hash: string;
  issued_by?: string | null;
  parent_id?: string | null;
  expires_at?: string | null;
};
export type Code = { id: string; member_id: string; member: string; created_at: string; last_used_at: string | null };
export type Store = {
  settings(): Promise<unknown>;
  loginBySub(sub: string): Promise<Login | null>;
  loginByEmail(email: string): Promise<Login | null>;
  /** Ties a Google account to a person, only when none is tied yet. False: another one got there first. */
  bind(memberId: string, sub: string): Promise<boolean>;
  member(id: string): Promise<StaffPassMember | null>;
  addPass(row: PassRow): Promise<string>;
  /** Cancels a pass and everything opened with it. */
  cancel(id: string): Promise<void>;
  used(id: string): Promise<void>;
  codes(): Promise<Code[]>;
  log(event: { actor: string | null; role: string | null; ok: boolean; reason: string; payload: Record<string, unknown> }): Promise<void>;
};
export type Deps = {
  store: Store;
  google: (token: unknown, clientId: string) => Promise<GoogleResult>;
  resolve?: (given: unknown, kinds?: readonly string[]) => Promise<StaffPassResult>;
  now?: () => number;
};
export type Answer = { status: number; body: Record<string, unknown> };

const refuse = (status: number, error: string): Answer => ({ status, body: { ok: false, error } });

export function readSettings(value: unknown): Settings {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const mode = v.mode === "on" || v.mode === "preview" ? v.mode : "off";
  return {
    mode,
    client_id: typeof v.client_id === "string" ? v.client_id : "",
    member_ids: Array.isArray(v.member_ids) ? v.member_ids.map(String) : [],
  };
}

export async function signIn(body: Record<string, unknown>, key: string, deps: Deps): Promise<Answer> {
  const { store } = deps;
  const now = deps.now || Date.now;
  const resolve = deps.resolve || ((given: unknown, kinds?: readonly string[]) => resolveStaffPass(given, {}, kinds));

  async function open(member: StaffPassMember, via: string, code: { id: string; issued_by?: string | null } | null): Promise<Answer> {
    const role = roleForStaffMember(member.role);
    if (!role) return refuse(403, "not_on_team_list");
    const pass = newStaffPass();
    const id = await store.addPass({
      member_id: member.id,
      kind: "session",
      token_hash: await staffPassHash(pass),
      parent_id: code && code.id,
      issued_by: code && code.issued_by,
      expires_at: new Date(now() + SESSION_MS).toISOString(),
    });
    // Cancelled while it was being used: the new sign-in was not there yet to be cancelled with it.
    if (code) {
      const still = await resolve(body.code, ["code"]);
      if (!still.ok) {
        await store.cancel(id);
        return still.status === 503 ? refuse(503, "unavailable") : refuse(401, "code_not_valid");
      }
    }
    await store.log({ actor: member.name, role, ok: true, reason: "signed_in", payload: { via, member_id: member.id, pass_id: id } });
    return {
      status: 200,
      body: { ok: true, pass, role, member: { id: member.id, name: member.name, role: member.role, team: member.team } },
    };
  }

  if (body.action === "google") {
    const settings = readSettings(await store.settings());
    if (settings.mode === "off") return refuse(403, "google_not_open");
    const checked = await deps.google(body.credential, settings.client_id);
    if (!checked.ok) return refuse(checked.status, checked.code);
    const { sub, email } = checked.identity;
    let login = await store.loginBySub(sub);
    if (!login) {
      login = await store.loginByEmail(email);
      // The address is on the list, but it was signed in before with another Google account: never handed over by itself.
      if (login && login.google_sub && login.google_sub !== sub) login = null;
    }
    const member = login && login.member;
    if (!login || !member || member.active !== true) {
      await store.log({ actor: null, role: null, ok: false, reason: "not_on_team_list", payload: { via: "google" } });
      return refuse(403, "not_on_team_list");
    }
    if (settings.mode === "preview" && !settings.member_ids.includes(member.id)) return refuse(403, "google_not_open");
    if (!login.google_sub && !(await store.bind(login.member_id, sub))) return refuse(403, "not_on_team_list");
    return await open(member, "google", null);
  }

  if (body.action === "code") {
    const found = await resolve(body.code, ["code"]);
    if (!found.ok) {
      if (found.status === 503) return refuse(503, "unavailable");
      await store.log({ actor: null, role: null, ok: false, reason: "code_not_valid", payload: { via: "code" } });
      return refuse(401, "code_not_valid");
    }
    await store.used(found.id);
    return await open(found.member, "code", found);
  }

  // Everything below is for somebody signed in with their own pass. A shared role key cannot make codes.
  const me = await resolve(key, ["session"]);
  if (!me.ok) return me.status === 503 ? refuse(503, "unavailable") : refuse(401, "sign_in_needed");

  if (body.action === "sign_out") {
    await store.cancel(me.id);
    return { status: 200, body: { ok: true } };
  }

  if (me.role !== "admin") return refuse(403, "admin_only");

  if (body.action === "codes") return { status: 200, body: { ok: true, codes: await store.codes() } };

  if (body.action === "code_add") {
    // Only a sign-in made with a code has a maker. No code from a code: the second would outlive the end of the first.
    if (me.issued_by) return refuse(403, "google_sign_in_needed");
    const member = await store.member(String(body.member_id || ""));
    if (!member || member.active !== true || !roleForStaffMember(member.role)) return refuse(400, "not_on_team_list");
    const codes = await store.codes();
    if (codes.filter((c) => c.member_id === member.id).length >= MAX_CODES) return refuse(409, "too_many_codes");
    const code = newStaffPass();
    const id = await store.addPass({ member_id: member.id, kind: "code", token_hash: await staffPassHash(code), issued_by: me.member.id });
    await store.log({ actor: me.member.name, role: me.role, ok: true, reason: "code_made", payload: { for_member_id: member.id, pass_id: id } });
    return { status: 200, body: { ok: true, code, id } };
  }

  if (body.action === "code_cancel") {
    const id = String(body.id || "");
    if (!(await store.codes()).some((c) => c.id === id)) return refuse(404, "code_not_found");
    await store.cancel(id);
    await store.log({ actor: me.member.name, role: me.role, ok: true, reason: "code_cancelled", payload: { pass_id: id } });
    return { status: 200, body: { ok: true } };
  }

  return refuse(400, "bad_request");
}
