# Filming plan and Templates moved from the top bar to the Calendar's globe menu

- **Why (the owner's yes, 24 Dec 2026):** a calmer top bar. In the first two days of the usage log (from 21 Dec) nobody on the team but the owner's own account opened either tab. Everybody lives in the Calendar.
- **What changed:** `#navTemplates` and `#navFilmingPlans` are gone from the header (and so from the phone's Tabs sheet). The globe menu (`_calClientLinksHtml`, 160) lists the client's profiles, then **Filming plan** (the Doc, one click) and **Templates** (their page). It now shows for every client, not only those with a handle on file. No switch, no database, no function.
- **The plan's link** is read from the Templates area each time (`fpLoaded`, `fpLinkForClient`), not from a copy kept by the card's Files menu, so a Doc linked a minute ago is there. The list loads when the menu opens; a faster click waits for it. No Doc: "Not linked yet", which opens the Filming Plans page on that client.
- **Back:** both pages have **Back to calendar**. A client picked on the "All templates" list still goes back to the list.
- **Phone title bar** (099) knew these pages by their tab. It now reads `<html data-sv-page>`, set with `currentNav` (065).
- **Kept:** the addresses, the "/" quick jump, the Kasper and Submit uses of the plans list.
- **Side effect:** an admin's tab names fit in full from 1366 px (they were compact there before).
- **Guard:** `docs/syncview-design/tests/calendar-client-menu-browser.js` (new).
- **Undo:** revert the merge.
