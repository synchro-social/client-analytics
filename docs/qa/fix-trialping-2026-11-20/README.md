# Ping Kasper on a trial version card: what it looks like (OPEN_REPAIRS 738)

Taken on 20 Nov 2026 in Chromium, on the offline test harness with a fictional client and card (the real page, built
from this branch; `trial-reels` answered by its own rule files; the Slack step caught in the test, so no message was
sent). Not taken on the live test client: the function and its column are not live before the merge, and the session
held no staff key. WebKit is not installed in the build container, so there are no WebKit pictures.

The card shots come from `TRIAL_PING_SHOTS=<dir> node test/trial-kasper-ping-browser.js`. Each exists at 1440 and 390.

| File | What it shows |
|---|---|
| `ping-chromium-p1-version-a-*.png` | A trial card whose own status is In Progress. Version A is on screen, its three pills read Kasper Approval, and each has the orange "!" button on its right end, as a normal card's pill does. |
| `ping-chromium-p2-version-b-*.png` | The same card with Version B on screen. B's pills read In Progress; one orange URGENT button stands at the right end of the "Trial · 2 versions" line, because Version A waits on Kasper. |
| `ping-chromium-p4-notice-*.png` | Just after pressing it and confirming: the notice "Kasper pinged. Sent Kasper a Slack DM." Behind it the button on the trial line is already green and reads Sent. |
| `ping-chromium-p4-sent-*.png` | Back on Version A after the ping: the three buttons are green ticks (sent). |
| `ping-chromium-p8-normal-*.png` | A normal card (trial off) with Video at Kasper Approval: its one "!" button on the Video pill, unchanged. |
| `kasper-board-chromium-not-pinged-*.png` | Kasper's Review Session with that kind of trial card waiting, no ping: the card's chip reads the client's name and TRIAL. |
| `kasper-board-chromium-pinged-*.png` | The same board after a ping: the chip and the line under the title read, in red with a bell, "SyncView pinged you, 4m ago" (the Urgent marker). |
