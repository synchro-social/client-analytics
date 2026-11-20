# Trial card: a version's thumbnail on the Calendar card, before and after (20 Nov 2026)

OPEN_REPAIRS 737. Offline harness, fictional data (`test/trial-tab-thumb-shape-browser.js` with
`TRIAL_THUMB_SHOTS=<dir>`), Chromium, at 1440 and 390 wide. Version A uses the card's own picture
(blue, vertical 9:16); B has its own vertical 9:16 (red); C a 4:5 (green); D a horizontal 16:9 (brown).
Every test picture has a white border, so a cut picture shows as a missing border.
`before/` is main, `after/` is the fix. WebKit: NOT RUN (not installed in the build container).
Not taken on the live site: no session holds a staff key, and the fix is not deployed before the merge.

| Shot | Before (main) | After (fix) |
|---|---|---|
| `chromium-1440-A.png` | The card's blue vertical picture, whole, centred, white border all round. | The same, pixel for pixel (same file size). |
| `chromium-1440-B.png` | A red block filling the picture box from edge to edge; no white border at the top or the sides: the vertical picture is blown up and cut to a wide strip. | The red vertical picture whole, with its border, exactly where the blue one sits on A. |
| `chromium-1440-C.png` | A green block filling the whole box, border cut. | The 4:5 picture whole and centred, a little wider than the vertical ones. |
| `chromium-1440-D.png` | A brown block edge to edge, side borders cut. | The horizontal picture whole, across the box, border all round. |
| `chromium-390-A.png` | The card's picture whole, the play button on it. | The same. |
| `chromium-390-B.png`, `-C`, `-D` | Two pictures stacked: the version's on top and the card's blue one under it, the play button on the second; the card's tools and tabs pushed off the screen. | One picture, the version's, whole, the play button on it; the tools, title and tabs right under it. |

Seen and left as it is: on desktop the A/B/C/D tab strip sits over the bottom edge of a tall picture.
It does the same on Version A and did before this change.
