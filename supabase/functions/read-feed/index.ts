// Supabase Edge Function: read-feed
//
// Read-only feed of a few clients' posts for an outside helper. GET only; one
// bearer token per helper, stored as a SHA-256 in public.read_feed_tokens with
// the client slugs it may read. See logic.mjs and docs/ops/READ_FEED.md.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { handle, INSTAGRAM_COLUMNS, POST_COLUMNS, TIKTOK_COLUMNS } from "./logic.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const LIMIT_MS = 6000;
const bounded = () => AbortSignal.timeout(LIMIT_MS);

async function rows<T>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

Deno.serve((req) => handle(req, {
  lookupToken: async (hash: string) => {
    const found = await rows(db.from("read_feed_tokens").select("slugs").eq("token_sha256", hash)
      .is("revoked_at", null).limit(1).abortSignal(bounded()));
    return found[0] || null;
  },
  posts: (slugs: string[], from: string, to: string) => rows(db.from("calendar_posts").select(POST_COLUMNS)
    .in("client", slugs).gte("scheduled_date", from).lte("scheduled_date", to)
    .order("scheduled_date").range(0, 999).abortSignal(bounded())),
  instagram: (slugs: string[], from: string, to: string) => rows(db.from("instagram_uploads").select(INSTAGRAM_COLUMNS)
    .in("client", slugs).gte("scheduled_for", from).lte("scheduled_for", to)
    .order("scheduled_for").range(0, 999).abortSignal(bounded())),
  tiktok: (slugs: string[], from: string, to: string) => rows(db.from("tiktok_uploads").select(TIKTOK_COLUMNS)
    .in("client", slugs).gte("scheduled_for", from).lte("scheduled_for", to)
    .order("scheduled_for").range(0, 999).abortSignal(bounded())),
  touch: async (hash: string) => {
    await db.from("read_feed_tokens").update({ last_used_at: new Date().toISOString() })
      .eq("token_sha256", hash).abortSignal(bounded());
  },
}));
