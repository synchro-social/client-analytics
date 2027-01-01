# 2027-01-01: a client could get the old page at the first opening on a phone

When the switch phone_ui_v1 answered before the client link check, no name was there to look up, and nothing asked again once the link was known. The page now asks again when it is drawn for the link (400, `_svpLink`). test/phone-first-opening-browser.js now holds the link check back once, so the case happens every run instead of by chance.
- An address pasted with brackets or a full stop after it (`<name@x.com>`, `name@x.com.`) was accepted on the onboarding form and in Sales Intake; it is asked for again now.
- Time Off: a pasted link or long unbroken word in a request note widened the whole page (phone and computer); it wraps now (`test/time-off-cover-browser.js`).
