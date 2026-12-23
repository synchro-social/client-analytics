# FIND ANYTHING — the one-hop retrieval router

Thumb's approved Calendar/Samples phone build and its actual screen gallery:
[implementation and evidence](audits/2026-10-14-thumb-calendar-samples/README.md).
Thumb Workload phone build: [native screens, changed journeys and checks](audits/2026-10-15-thumb-workload/README.md).
Thumb Messages phone build: [screens, native contracts and checks](audits/2026-10-15-thumb-messages/README.md).


Prism's full phone review: [coverage and batch evidence](audits/2026-10-07-prism-phone/README.md),
[screen/state matrix](audits/2026-10-07-prism-phone/COVERAGE.md).

Staff Expanded phone final pass: [before/after and verification](audits/2026-10-07-phone-final-pass/README.md),
[interactive comparison](audits/2026-10-07-phone-final-pass/gallery.html), and
the native fictional-data runner `qa/staff-phone-final-pass.js`.

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. The inbound webhook remains, and STEP 7 credential revocation is still owner-gated. The Linear and migration links below route to retained history and cutoff context; current production work is native. Read the cutoff record before applying an older flip or sync procedure. See [cutoff record](ops/LINEAR_CUTOFF_RUNBOOK.md).

> **The rule this doc keeps: any documented fact in ≤2 opens from here.**
> Draft shipped by the 2026-07-19 vault audit (P4 proposal — owner ratifies by
> merging). If this router ever fails to route you, add the missing row in the
> same session: that is the router's maintenance covenant.
>
> Cross-repo citation convention (always): `` `path` `` in the `` `repo` ``
> repo — never a bare cross-repo path. Both repos are **public**: patterns,
> not particulars, in everything you write back.

## I want to know… → open exactly this

### The company (business level)

| Question | Open |
|---|---|
| What IS this company — offerings, clients, team, tools, how it all connects | **The Enterprise Atlas** — `docs/ATLAS.md` in the `synchrosocial` repo (11 floors; start at its floors table) |
| Why are we doing the atlas / step-back work; owner pins P1–P4 | `docs/vision/STEP_BACK_2026-07-18.md` (this repo) |
| Open owner/Kasper questions and their answers | Atlas — OQ ledger + Kasper-questions appendix |
| The full client journey, stage by stage (traffic → booking → sales → onboarding → production) | `docs/CLIENT_LIFECYCLE_MAP.md` (mirrored in both repos — check its drift banner) |

### The website & marketing (`synchrosocial` repo)

| Question | Open |
|---|---|
| Which page uses which funnel/booking calendar; why the funnels are shaped this way | `docs/ECOSYSTEM_MAP.md` in the `synchrosocial` repo |
| Ads, pixel, tracking, CAPI, HubSpot — state, IDs, decisions | `docs/meta-ads/README.md` in the `synchrosocial` repo (runbook + research sit beside it) |
| How to edit site pages, colors, images; deploy | `README.md` in the `synchrosocial` repo |

### SyncView (this repo)

| Question | Open |
|---|---|
| I'm a new session — what is this system? | `docs/START_HERE.md` (**always first**) |
| Why is it like this, and was it tried before? | The logbook: `node scripts/repair-notes.js <words>`. New notes are files in `docs/ops/repairs/`; 1 to 933 are in `docs/ops/OPEN_REPAIRS.md` |
| What do C3, gates, lanes, fingerprints, Track B, and other project terms mean? | `docs/GLOSSARY.md` (plain-English definitions) |
| Where does file/folder X live? | `REPO_MAP.md` |
| Which n8n webhooks / Edge Functions does the app call? | `docs/truth/ENDPOINTS.md` |
| Supabase tables, flags, write contracts | `docs/truth/SUPABASE.md` |
| n8n workflow inventory & state | `docs/truth/N8N.md` |
| Google Sheets tabs, roster truth | `docs/truth/SHEETS.md` |
| Linear teams/states/what syncs | `docs/truth/LINEAR.md` |
| Expanded phone layout and before/after proof for the review dashboard and admin pages | `docs/syncview-design/proofs/kasper-admin-expanded/README.md` |
| Phone polish round 1: personal Time Off, sign-in controls, phone screenshots and desktop proof | `docs/audits/2026-10-06-phone-polish-round-1/README.md` |
| How surface X behaves in `index.html` | `docs/truth/APP.md`, then `docs/independence/SYSTEM_MAP.md` §4 for the full surface catalog |
| Feature X's contract/spec | `docs/features/<FEATURE>.md` (each carries a status header — believe it) |
| Operational runbooks (new client, monitoring, flip, backups) | `docs/ops/` — new-client setup is `docs/ops/NEW_CLIENT_ONBOARDING.md` |
| Should this repo go private, and what would it cost? | `docs/ops/REPO_PRIVATE_COST_STUDY_2026-09-24.md` (decision: stays public; private deferred to SyncView v2) |
| "Share with client" fails / a client link is missing, invalid, or needs re-issuing | `docs/ops/NEW_CLIENT_ONBOARDING.md` §6k (how the review token is provisioned and how to verify it; rotation stays owner-gated behind full re-issue — `ROLLBACK.md` F35) |
| How is the installed F27 safety net operated or source-exactly recovered? | Per-team incident: `docs/ops/FLIP_RUNBOOK.md` §R2. Executed install and defective-release recovery: `docs/ops/F27_INSTALL_RUNBOOK.md` + generated `docs/ops/F27_INSTALL_CHECKLIST.md`. F27 was installed and final-verified 2026-08-02; the 2026-08-01 failed attempt and Section 7 recovery remain in `EXECUTION_LOG.md`. |
| The n8n→EF / Linear-replacement programs | `docs/independence/INDEPENDENCE_PLAN.md` (entry), specs beside it |
| Where is the Graphics flip right now, what blocks it, and what happens next? | `docs/independence/GRAPHICS_FLIP_STATUS.md` — living status: current verdict, open blockers with their state, PR merge order, owner decisions on record, and the ordered path to cutover. Gate evidence stays in `docs/independence/B4_READINESS.md`; the operator sequence stays in `docs/ops/FLIP_RUNBOOK.md`. |
| How to test; which suite gates what | `docs/testing/README.md` |
| Which GitHub Actions workflows exist, when they last ran, and which need review? | `docs/audits/2026-09-26-github-workflows-inventory.md` (dated, read-only inventory; refresh run dates before acting) |
| What each surface *promises* (quality tiers) | `docs/QUALITY_TIERS.md` |
| Live state, kill switches, one-step rollback | `ROLLBACK.md` (the law + Live State table) |
| What happened on date X (deploys, flags, incidents) | `EXECUTION_LOG.md`; entries older than 60 days are in `docs/ops/execution-log-archive/` (one file per month; search there too, the main file keeps only a heading line for them) |
| Is surface X freshly proven to work? | `docs/testing/ASSURANCE_LEDGER.md` |
| Production-tab design kit & gates | `docs/syncview-design/` (start at its README) |
| The house skills (QA fleet, skill-forge, night-shift) | `.claude/skills/` — when-to-use map in `docs/testing/README.md` |

### The registers (numbered things people cite)

| You saw… | It lives in | Grep |
|---|---|---|
| `F123` (system finding) | `docs/independence/CUTOVER_AUDIT_2026-07-13.md` | `rg '\bF123\b'` |
| `D-36` (owner decision) | `ROLLBACK.md` Live State + `EXECUTION_LOG.md` | `rg '\bD-36\b'` |
| `OQ-12` / `KQ-2` (owner/Kasper question) | Atlas — `docs/ATLAS.md` in the `synchrosocial` repo | `rg 'OQ-12'` there |
| `VA-3` (vault-audit finding) | `docs/audits/2026-07-19-vault-audit.md` | `rg '\bVA-3\b'` |
| `P3` (owner pin) | `docs/vision/STEP_BACK_2026-07-18.md` | — |
| `OPEN_REPAIRS 733` or `repairs/2026-12-24-…` (a logbook note) | `docs/ops/OPEN_REPAIRS.md` or that file in `docs/ops/repairs/` | `node scripts/repair-notes.js 733` |
| A dated audit | `docs/audits/` (immutable evidence; conclusions live in `docs/truth/`) | — |
| F27 corrective source proof | `docs/audits/2026-07-21-f27-corrective-source-proof.md` | `rg 'P1-1|P1-2|Safe drill contract'` |
| F27 install operator toolkit proof | `docs/audits/2026-07-22-f27-install-operator-toolkit.md` | `rg 'Preparatory|private round-trip|source-exact|nothing live'` |
| Production/Graphics full-day gap audit (F200–F205) | `docs/audits/2026-07-23-production-tab-graphics-gap-audit.md` | `rg 'One ranked punch list|F200|Owner-reproduced'` |

## For the owner (no session running)

Bookmark two GitHub pages: **the Atlas** (`docs/ATLAS.md` in `synchrosocial`)
and **this router**. On any GitHub repo page, press `t` and type a filename to
fuzzy-find it; press `/` to search text across the repo. Atlas floor → linked
doc is the intended two-hop path for every company-level question; this
router is the same thing for system-level questions.

## When the answer isn't documented

1. Check `docs/archive/` last, never first (it's superseded history).
2. If it's a business fact only a human knows: it becomes an OQ (owner) or KQ
   (Kasper) in the atlas — don't guess, don't invent.
3. When you learn the answer anywhere else (live system, owner message), ship
   it into the owning doc **in the same session** — sessions feed the vault.

Staff phone tap/refresh responsiveness and shared controls: [dated findings and limits](audits/2026-10-12-phone-responsiveness/README.md), [native comparison gallery](audits/2026-10-12-phone-responsiveness/gallery.html), and [check receipts](audits/2026-10-12-phone-responsiveness/CHECKS.md).

Shared staff phone Tabs grid: [native comparisons and verification](audits/2026-10-12-staff-tabs-grid/README.md).
## Phone round 2

The owner's client-picker, More, status-colour, shared-handle and thumbnail feedback is recorded in [the phone round 2 report](audits/2026-10-13-phone-round-2/README.md), with a native before/after gallery and check receipts.
