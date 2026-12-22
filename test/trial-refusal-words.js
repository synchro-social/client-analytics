'use strict';
/* Every refusal of the trial-reels function has a sentence of its own on the staff card (TRL_ERRORS, 189), or stands here as one
   a person cannot cause: only a broken page or a wrong setup of the server gets it, and the general sentence serves. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const NO_WORDS = ['attempt_invalid', 'direction_invalid', 'gateway_unreachable', 'invalid_clients', 'kind_invalid', 'nothing_to_set', 'part_change_only', 'part_invalid',
  'pass_client_only', 'request_failed', 'request_id_invalid', 'route_secret_missing', 'stage_invalid', 'too_many_clients', 'value_required',
  'unknown_action', 'invalid_client', 'post_id_required', 'not_v2', 'step_invalid', 'edited_invalid',
  // The database did not answer (a 500): the page asks again by itself, then says that the change did not save.
  'switch_unreadable', 'switch_row_unreadable', 'card_unreadable', 'deliverable_unreadable', 'versions_unreadable', 'history_unreadable', 'roster_lookup_unavailable'];
const dir = path.join(root, 'supabase', 'functions', 'trial-reels');
const fn = fs.readdirSync(dir).filter((f) => /\.(ts|mjs)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const codes = new Set([...fn.matchAll(/(?:refuse\(|Refusal\(\d+, |error: |code: )["']([a-z]+(?:_[a-z0-9]+)+)["']/g)].map((m) => m[1]));
const page = fs.readFileSync(path.join(root, 'src', 'index', '189-trial-reels-card.js.part'), 'utf8');
const from = page.indexOf('const TRL_ERRORS = {');
const said = new Set([...page.slice(from, page.indexOf('\n    };', from)).matchAll(/^\s+([a-z_0-9]+):/gm)].map((m) => m[1]));
const bad = [...codes].filter((c) => !said.has(c) && !NO_WORDS.includes(c));
if (from < 0 || codes.size < 40 || said.size < 40) { console.error('FAIL  the lists were not found (' + codes.size + ' codes, ' + said.size + ' sentences)'); process.exit(1); }
if (bad.length) { console.error('FAIL  refusals with no sentence in TRL_ERRORS (189): ' + bad.join(', ')); process.exit(1); }
console.log('trial-refusal-words: ' + codes.size + ' refusals, all said in words');
