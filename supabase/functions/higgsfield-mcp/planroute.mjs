// Since 2026-11-29 every Higgsfield model (video and image) is made on the
// team's Higgsfield plan through Higgsfield's own connector. The old pay per
// use API route behind create is not topped up, so a Higgsfield model sent
// there fails with "credit balance too low" after a dollar price card that
// should never have been shown. This answer replaces that route: no price, no
// dollars, just where to make it. Only the direct models (GPT Image) still run
// here.

export const PLAN_ROUTE_TEXT = "This model is made on the team's Higgsfield plan, not here. Plan credits are already paid for, so there is no price and nothing to approve: make it right away with the Higgsfield custom connector (named "Higgsfield", address https://mcp.higgsfield.ai/mcp, added from the MCP tab on Higgsfield's website, not the one in Claude's connector library), using the prompt and settings you already have. If that connector is not in this chat, ask the person to connect it (guide higgsfield-plan) and stop. Do not talk about dollars or cost for it, and do not switch to SyncMate's own GPT Image unless the person asks for it.";

export function planRouteAnswer(tool, model) {
  const done = tool === "create" ? " Nothing was made here and nothing was charged." : tool === "run_recipe" ? " Nothing was run here and nothing was charged." : "";
  return PLAN_ROUTE_TEXT + done + (model ? ` (Model asked for: ${model}.)` : "");
}
