// note-reactions: what a request may ask for, separate from Deno so Node tests can drive it.
export const EMOJI = ["❤️", "👍", "🔥", "😂", "🎉", "🙏"];
export const MAX_BODY = 4096;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function keyFitsMember(keyRole, memberRole) {
  if (keyRole === "admin" || keyRole === "smm") return memberRole === keyRole;
  return keyRole === "creative" && (memberRole === "editor" || memberRole === "designer");
}

// Null when anything is missing or off: nothing is guessed.
export function shapeRequest(body) {
  const ids = Array.isArray(body?.note_ids) ? [...new Set(body.note_ids.map(String))] : [];
  const out = {
    surface: body?.surface, client: String(body?.client || ""), card: String(body?.card_id || ""),
    ids, emoji: body?.emoji, member: String(body?.member_id || ""), on: body?.on,
  };
  return (out.surface === "calendar" || out.surface === "sxr") && SLUG.test(out.client) && ID.test(out.card)
    && ids.length >= 1 && ids.length <= 4 && ids.every((id) => ID.test(id))
    && EMOJI.includes(out.emoji) && UUID.test(out.member) && typeof out.on === "boolean" ? out : null;
}
