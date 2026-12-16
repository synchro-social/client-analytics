# SyncView polish, December 2026

This log covers the staff Calendar, the admin review queue, client review, SyncLinear and Workload. Repeated observations use the same steps at least twice. A single observation is marked **seen once**. The lab uses fictional data and intercepts network traffic. The live and preview sites share one database.

| Page | What I tried | What happened | Expected | Impact | Status |
| --- | --- | --- | --- | --- | --- |
| All pages | Leave a clean tab hidden on the current build. Start without a version header and let the host send one on the next check. | The tab reloaded even though the app had not changed. | Compare version tags, dates and build names with their own kind. | High, unexpected reload | Fixed. Chromium switches between all three sources and still detects a real update. |
