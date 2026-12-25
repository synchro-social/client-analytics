# The published site is an allowlist (2026-09-29)

**Owner decision, 2026-09-29:** the repository stays public, and the live site
publishes only the files the app needs. Plan step 2 of
`docs/plans/2026-09-29-repo-private-plan.md`, done on its own.

## Why

Until now GitHub Pages served the repository root, so `syncview.synchrosocial.com`
also answered `/docs/...`, `/CLAUDE.md`, `/scripts/...`, `/migrations/...` and
`/supabase/...` to anyone. Measured live on 2026-09-29: 14 of 17 source addresses
probed returned 200 (`node scripts/pages-site.js probe`). Nothing the app loads
lives there. Publishing an allowlist removes the copies whether the repository is
public or private.

## What is published, and what is not

Published (138 files at the time of writing; the count moves with each build of `js/`): `index.html`, `404.html` (the deep-link and onboarding-form
router), `version.json` (the build's own name, written by the page build; the page carries the same name, and an
open tab compares the two to learn that a newer build is out: OPEN_REPAIRS 813), one stub page per top-level address (the list is the router's own `TOP`
list, `scripts/build-route-stubs.js`), `_redirects` (the host's rule file, written from that
same list: it serves the app page itself at every clean address), `CNAME`, the three logo/favicon images, and
the folders the app loads at run time: `js/` (the split parts), `nav-icons/`,
`thumbnail-styles/`, `onboarding-ai/`, `onboarding-audio/`, `onboarding-video/`.

Not published: everything else, including `docs/`, `scripts/`, `migrations/`,
`supabase/`, `test/`, `qa/`, `src/`, `n8n-backups/`, the root `*.md` files and
`package.json`. **`thumbnails/`** (SyncThumbnails, a separate mock-up the app never
loads; its README calls its smart-picks mock data) is no longer served at
`/thumbnails/`. To serve it again, add `'thumbnails'` to `PUBLISHED_DIRS` in
`scripts/pages-site.js` (one line).

**One file exists only in the published site (since 24 Dec 2026): `js/sv-style-<content hash>.css`**, the large `<style>`
block of `index.html`. A browser keeps it, where it downloads the page itself at every opening. The repository's
`index.html`, and every test that reads it, stays one page (`splitStyle` in `scripts/pages-site.js`).

## Built at publish (since 2026-10-15)

`index.html`, `js/sv-*.js` and `src/index/INDEX.md` are no longer committed. The
build job runs `.github/actions/build-index` (the same `npm run build:index`),
then `scripts/pages-retained-bundles.js` puts back the older content-hashed
bundles the site has always kept (every bundle committed before the switch, plus
the bundles of the last 30 builds after it, each rebuilt from its own commit), and
only then builds the allowlisted folder below. Since OPEN_REPAIRS 720 the whole-script
file `js/sv-full-<hash>.js` is kept only for the newest 10 of those builds (`--full=10`):
it is loaded only while a page is read, and `index.html` is cached at most 10 minutes,
so an older tab never asks for it again; its parts and lazy areas all stay. The checkout is full history
(`fetch-depth: 0`) for that step. Before the switch, the folder built this way from
the same commit was byte-identical to the one built from the committed files
(616 files). Way back: `ROLLBACK.md`, "Committed build output".

## How it works

- `scripts/pages-site.js build` copies the allowlist into `.pages-site/`.
- `.github/workflows/pages-site.yml` builds it, runs
  `test/pages-site-allowlist.js` (bytes and statuses against today's whole-repo
  serving; source addresses must 404; every repository path the page and scripts
  reference must be published) and
  `docs/syncview-design/tests/pages-site-browser.js` (32 addresses booted in a
  real browser), then uploads the folder as a one-day artifact. **Pull requests
  never deploy.** The deploy job runs only from `main`, and only when the
  repository's Pages source is "GitHub Actions". Until the owner switches that
  setting, the workflow builds and checks and deploys nothing, and the branch
  build keeps serving the site exactly as before.
- Adding a page: a new root `.html` that is neither `index`, `404` nor a route stub
  fails the build on purpose. A new runtime folder or file: add it to
  `PUBLISHED_DIRS` / `PUBLISHED_FILES`; the test fails if the app references a
  repository path that is not published.

## Switching it on (owner, in a quiet hour)

1. Merge the pull request. The `Pages site` run on `main` builds and checks; its
   summary says `Pages source: legacy` and it deploys nothing.
2. Settings, Pages, Build and deployment, Source: **GitHub Actions**
   (https://github.com/sidney-afk/client-analytics/settings/pages).
3. Straight away, open https://github.com/sidney-afk/client-analytics/actions/workflows/pages-site.yml
   and choose **Run workflow** on `main`. This publishes
   the folder. (GitHub does not document whether the old content keeps serving in
   the gap between steps 2 and 3, so do them one after the other.)
4. Check: `node scripts/pages-site.js probe` should end with
   `0 app addresses failing, 0 of 17 source addresses still published` and exit 0.
   The command exits 1 while any app address fails or any source address is still
   published, so before the switch it exits 1 by design.
5. Confirm Settings, Pages still shows the custom domain with a passing DNS check
   and "Enforce HTTPS" on.

## Way back (one setting)

https://github.com/sidney-afk/client-analytics/settings/pages, Build and deployment, Source: **Deploy from a branch**, branch
`main`, folder `/ (root)`. The next `Pages site` run reads the source, sees it is
no longer Actions and skips the deploy, so nothing else needs changing. This
re-publishes the whole repository (the exposure above comes back), so it is an
emergency exit, not a resting state.

## Evidence recorded with the change

- Local, offline, both against today's whole-repo serving and the site folder:
  `node docs/syncview-design/tests/pages-site-browser.js --compare` boots all 32
  addresses (15 staff pages, 4 deep links plus an unknown path, 5 onboarding and
  intake forms, the weekly report, 4 legacy entry links, 2 client share links)
  with identical outcome, js part counts and address-bar path from both, and 5
  source addresses answer 404 from the site folder and 200 from today's.
- The gate proves it can fail: removing `js/` from the list fails on a missing
  loader part; removing `thumbnail-styles/` fails on an unpublished referenced
  path; adding `docs/` or `CLAUDE.md` fails on a published source address; a stray
  root `.html` fails the build.
- Test client: nothing here writes or reads client data. Every backend call is
  answered empty and addresses use invented names, so no client name or slug
  appears in the change.

## GitLab and Netlify (since 15 Nov 2026)

GitHub Actions cannot run since the GitHub account was suspended (10 Nov 2026), so
`pages-site.yml` is paused. The site is now served by **Netlify** (the custom domain
points there) and published from GitLab by the `site-deploy` job in `.gitlab-ci.yml`.

**When it runs:** on every push to `main` that touches the site's inputs (the same path
list as `pages-site.yml`, plus `scripts/netlify-site-deploy.js` and `.gitlab-ci.yml`).
`site-deploy-manual` is the same job, run by hand: GitLab, client-analytics, Build,
Pipelines, newest `main` pipeline, play `site-deploy-manual`.

**What it does, in order** (any failure stops it before the deploy):

1. `npm run build:index`, then `node scripts/pages-site.js build --out=.pages-site`
   (the same allowlist; nothing outside it is published).
2. `node test/pages-site-allowlist.js`, then, when the image can launch Playwright
   (it is `mcr.microsoft.com/playwright:v1.56.1-noble`), the offline browser gates
   `docs/syncview-design/tests/prod-write-gateway-browser.js` and
   `docs/syncview-design/tests/pages-site-browser.js`. If Playwright cannot start, the
   log says `SKIPPED the browser gates` and why.
3. `node scripts/netlify-site-deploy.js deploy`:
   - **Carry-over instead of `pages-retained-bundles.js`.** GitLab history starts at a
     snapshot that never tracked `index.html`, so that script adds nothing there. This
     step reads the file lists of the last 5 production deploys from the Netlify API
     (read only; every page of each list, since Netlify returns 100 entries a page) and
     copies into the folder every `js/sv-*.js` bundle the new build lacks, read from
     that deploy's own address, so a tab open on an earlier page still finds its files.
     An older `js/sv-full-*.js` is carried only if the page being replaced names it
     (OPEN_REPAIRS 720 rule). Each carried file is checked against the SHA-1 Netlify
     lists. Netlify reports paths in lower case, so paths are compared ignoring case.
     The first run (15 Nov 2026) read only the first 100 live files, so it carried
     nothing; reading 5 deploys back lets the next run put back anything it missed.
     A file is read from `https://<deploy id>--<site name>.netlify.app`, then from the
     deploy's listed address. If neither serves it (an older deploy's address answered
     401 on 15 Nov 2026), the log prints a `WARN` line with the deploy, its date and the
     status, and that file is skipped: carry-over never blocks a deploy. A file whose
     bytes do not match Netlify's SHA-1 still fails the job.
   - `netlify deploy --prod --dir .pages-site --site $NETLIFY_SITE_ID` with
     netlify-cli `27.14.2` (pinned).
   - Verifies the live `index.html` equals the built one and its `sv-full` chunk answers
     200 with the built bytes; red otherwise.

`NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` are protected, masked, hidden project
variables: only `main` pipelines get them, and the job never prints either.

**Way back:** Netlify keeps every deploy. In the Netlify site's Deploys list, open the
previous deploy and choose "Publish deploy". To stop automatic deploys, remove the
`site-deploy` job from `.gitlab-ci.yml` (the manual job can stay).

### Batched site deploys (17 Nov to 9 Dec 2026, ended)

Netlify charged about 15 credits per production deploy, so from 17 Nov the site deployed
only three times a day or on `[site-now]`. Since 9 Dec 2026 the site is on Cloudflare
Pages, which has no deploy credits: every push to main that touches the site deploys it
(`site-deploy`), `[site-now]` is harmless, and `site-deploy-scheduled` is gone. By hand:
run `site-deploy-manual` on the main pipeline.

## Cloudflare Pages (live since 9 Dec 2026)

syncview.synchrosocial.com is served by Cloudflare Pages (project `syncview`, production
branch main; also https://syncview.pages.dev/). The domain's DNS is on Cloudflare.

- **When:** `site-deploy` on every push to main that touches the site; `site-deploy-manual` by hand.
- **How:** `scripts/cloudflare-site-deploy.js` creates the project if missing, uploads
  `.pages-site` with wrangler (pinned in `WRANGLER_VERSION`), then checks the live
  `index.html` equals the built one, that a clean address (`/calendar/deploy-check`) answers
  with those same bytes, which is the host reading `_redirects`, and that `version.json` is served as built,
  which is what the "new version" reminder in open tabs reads. A failure fails the job.
- **Older script files (24 Dec 2026, `repairs/2026-12-24-old-page-keeps-its-scripts`):** before the upload of the live site,
  `scripts/pages-keep-files.js` puts back the `js/sv-*.js` files of every release that was live in the last 48 hours, so a page
  opened before the publish still finds its own. If the live release cannot be read, nothing is uploaded: run it again.
- **Previews (15 Dec 2026, OPEN_REPAIRS 801):** `syncview-preview.yml` uploads a pull request's page as branch
  `pr-<number>`, served at `https://pr-<number>.syncview.pages.dev/`. It runs on the live backend, so a save
  there is real: use the test client. The live address only changes on a deploy of branch main.
- **Netlify:** no longer deployed to. The Netlify site stays untouched until about
  16 Dec as the way back (point the `syncview` CNAME at `cerulean-meerkat-bdbf73.netlify.app`,
  DNS only), then gets cancelled.
- **Secrets:** `CLOUDFLARE_API_TOKEN` (Pages Edit) and `CLOUDFLARE_ACCOUNT_ID`,
  protected, masked, hidden GitLab variables, main only.
- **Undo:** docs/ops/GITHUB_RETURN_CHECKLIST.md, section 3.
