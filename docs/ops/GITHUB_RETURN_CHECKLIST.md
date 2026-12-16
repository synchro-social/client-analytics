# Moving back from GitLab to GitHub: checklist

GitHub suspended the account on 10 Nov 2026. Everything moved to GitLab (group
`synchro-social`). This file lists every change made for that move, so a move back
forgets nothing. **Add a line here whenever something new is changed for GitLab.**

Tick each box in order when the GitHub account is back.

## 0. Before starting

- [ ] GitHub account reinstated (request filed 10 Nov 2026; the reply goes to the account's main address).
- [ ] Freeze merges on GitLab while moving (tell every session and lane).

## 1. Code: all four projects

GitLab `main` of each project started as a **snapshot** (one "Fresh start on GitLab" commit), not as
GitHub's history. So GitLab's commits must be replayed on top of GitHub `main`, not force-pushed over it.

| Project | GitHub main at the move | GitLab snapshot commit |
|---|---|---|
| client-analytics | f227e6ae1 (includes the carousel and thumbnail fixes deployed by hand 11-12 Nov) | db3bf24 |
| synchro-pipelines | 17e030a1 | 3e58475b |
| synchro-brain | see its first GitLab commit | first GitLab commit |
| synchrosocial (website) | see its first GitLab commit | first GitLab commit |

- [ ] For each project: list GitLab commits after the snapshot commit (`git log <snapshot>..main`), then cherry-pick them, in order, onto a branch from GitHub `main` and open one PR.
- [ ] client-analytics: renumber any `## N.` OPEN_REPAIRS entry made on GitLab if GitHub has used the same number meanwhile; check for duplicate headers.
- [ ] Open GitHub PRs frozen on 10 Nov: #2667 and #2674 were brought to GitLab as merge requests (session Restore, 16 Nov); close them on GitHub as carried over. #2670 and #2673 (trial card) were re-applied on GitLab `main` as their own merge requests (session Trialbuild2, 16 Nov); close them on GitHub as carried over. #2664 was a diagnostic draft (close). #2669, #2671, #2672 had no saved branch.
- [ ] Merge requests still open on GitLab: finish or carry over.
- [ ] Visibility: client-analytics was **public** on GitHub; every GitLab project is **private**. Before pushing GitLab work back to the public repo, run `node scripts/repo-identity-exposure-check.js --diff="origin/main"`: GitLab commits were not gated by that check in CI.

## 2. Edge Functions (Supabase)

- [ ] GitLab deploys through `.gitlab-ci.yml` (jobs `bom-check`, `deploy-functions`, `deploy-functions-manual`, `site-deploy`, `site-deploy-manual`) and `scripts/gitlab-ef-deploy.js`. On return: delete `.gitlab-ci.yml`, the two `scripts/gitlab-*` and `scripts/netlify-site-deploy.js`, `.gitlab/deploy-functions.txt`, and the "GitLab interim lane" section of `docs/ops/EF_AUTO_DEPLOY.md`.
- [ ] Functions deployed from GitLab are newer than what GitHub's fingerprints expect. Before the first GitHub deploy lane runs, compare live versions with GitHub `main` (after the cherry-picks) so nothing live goes backwards. Live on 16 Nov: higgsfield-mcp v117, thumbnail-titles v38, thumbnail-title-prompts v35, caption-generate v29, pipeline-google v42, plus anything listed in the history files since.
- [ ] The GitLab lane refuses the three Section 4 functions, calendar-upsert and the safeguard-gated functions: none of those changed on GitLab, unless a later line here says so.
- [ ] **The brain adapter** (`supabase/functions/_shared/brain-repo.mjs`, OPEN_REPAIRS 722): brain, the SyncMate connector (higgsfield-mcp clientinfo, studioprofile), caption-generate, pipeline-google and thumbnail-title-prompts read and write the brain on GitLab with the Supabase secret `BRAIN_GITLAB_TOKEN`. It falls back to GitHub when that secret is not set. On return: put the brain back on GitHub first (set the non-secret `BRAIN_BACKEND` to `github` and make sure `BRAIN_GITHUB_TOKEN` holds a token that can write to `synchro-social/synchro-brain`), then check SyncMate reads and saves a brain and the handbook. **Do not delete `BRAIN_GITLAB_TOKEN` yet:** vault-sync still needs the GitLab token. Delete it only when vault-sync no longer uses it.

## 3. Hosting and DNS

- [ ] SyncView site: moved from GitHub Pages to Netlify (site `cerulean-meerkat-bdbf73`) on 10 Nov; DNS `syncview` CNAME points at Netlify. GitLab deploys it to Netlify on merge. On return: re-enable GitHub Pages for client-analytics, point the `syncview` CNAME back, wait for its certificate, then stop the Netlify site.
- [ ] Website (synchrosocial.com): moved to Netlify (site `gentle-gumdrop-0be1c0`); the apex and `www` records at the domain registrar point at Netlify. Email records (Gmail and its verifications) were not touched. On return: point apex and `www` back to GitHub Pages, keep the email records as they are.
- [ ] Website deploys from GitLab (synchrosocial MR !1, Sidney's go 16 Nov): `.gitlab-ci.yml` (jobs `build`, `deploy`, `deploy-manual`) publishes `dist/` to Netlify on every push to `main`, using the synchrosocial project's masked, hidden, protected CI variables `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`. To stop it at once: delete those two variables. To undo it: delete `.gitlab-ci.yml` and `scripts/netlify-deploy.mjs` and the README section "GitLab and Netlify" in synchrosocial, re-enable `.github/workflows/deploy.yml` (GitHub Pages, Source = GitHub Actions), point DNS back (line above), then stop the Netlify site.
- [ ] Cloudflare Pages (live since 9 Dec 2026): synchrosocial.com, www and syncview.synchrosocial.com are served by Cloudflare Pages (projects `synchrosocial` and `syncview`); the domain's nameservers moved from Namecheap to Cloudflare, which now holds all DNS records (email records unchanged). Neither repo deploys to Netlify any more (SyncView: `.site-deploy` runs `scripts/cloudflare-site-deploy.js`; website: `deploy-cloudflare` jobs). On return: deploy to GitHub Pages again, point the records in Cloudflare DNS at it, then delete the Cloudflare jobs, scripts and doc sections, the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` variables on both GitLab projects, and revoke the token in Cloudflare.
- [ ] Old app bundles: three part bundles from 13 Nov could not be carried over to Netlify (accepted). Nothing to do.

## 4. Secrets and tokens to revoke or move

- [ ] GitLab CI variables on client-analytics (masked, hidden, protected): `SUPABASE_ACCESS_TOKEN` (Edge Functions read-write, one project, 90 days from 14 Nov), `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`. Revoke the Supabase and Netlify tokens at their source once GitHub's lanes work again.
- [ ] GitLab CI variables on synchrosocial (masked, hidden, protected, `main` only): `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID` (website deploy, section 3). Revoke that Netlify token at its source once GitHub Pages serves the website again.
- [ ] Supabase secret `BRAIN_GITLAB_TOKEN` (section 2): keep it until vault-sync stops using it.
- [ ] The GitLab token the cloud sessions use (`GITLAB_TOKEN`, user "Synchro House") in the cloud environment settings.
- [ ] GitHub's own `production` Environment token: check it has not expired while the account was suspended.

## 5. Checks GitHub ran that GitLab does not

- [ ] GitLab runs only the deploy checks. GitHub Actions also ran the full test suite, the browser gauntlets, `schedule-guard` (assurance ledger freshness), the identity-exposure check, production-polish and the dawn check. Once back on GitHub, run the full suite once on the merged `main` before trusting it.
- [ ] The Tier 0 assurance ledger rows expired on 17 Nov while no guard ran: re-prove them (`qa/dawn/tier0-live-proof.js`) so `schedule-guard` is not red on day one.

## 6. Local copies and sessions

- [ ] Sidney's computer: `D:\synchro-pipelines` and `D:\synchro-brain` were switched to GitLab with `git remote set-url origin https://gitlab.com/synchro-social/<repo>.git`. On return: set them back to `https://github.com/sidney-afk/<repo>` and `git pull`.
- [ ] Kasper: no local copy to switch (Sidney, 16 Nov).
- [ ] synchro-pipelines `SETUP.md`, `CLAUDE.md` and `doctor.py` name GitLab as the home: point them back.
- [ ] Cloud sessions: the environment's repositories are the GitHub ones; while on GitLab, sessions clone GitLab with `GITLAB_TOKEN`. Nothing to change on return except removing that token.

## 7. Scheduled watchers

- [ ] The SyncView supervisor's watchers write their history to synchro-pipelines on GitLab, and the review-board watcher opens fixes as GitLab merge requests. On return: edit each scheduled task's prompt back to GitHub (list them with the scheduled-task list; their names start with "SyncView").
- [ ] Watcher history written on GitLab (`supervisor/history/syncview/`) comes back with the synchro-pipelines cherry-picks (section 1). The 10-14 Nov offline log is already in it.
- [ ] Connector scheduled checks: re-point the two check prompts.
- [ ] Thumbnail revision scan: it now runs from the database timer `thumbnail-revision-scan-tick` (OPEN_REPAIRS 781). Keep it. Do NOT turn `thumbnail-revision-scan.yml` or the `gh-dispatch-thumbnail-revision-scan` job back on, or the scan runs twice.

## 8. Backups

- [ ] Private GitLab project `code-history-backup` holds the full GitHub history as of 10 Nov (client-analytics and synchrosocial as branches, synchro-brain and synchro-pipelines as bundle files on branch `bundles`). Keep it until GitHub has been back for a month, then delete it.
- [ ] n8n "SyncView - Weekly Backup" stopped zipping the repo on 25 Oct, so it needs no change.
