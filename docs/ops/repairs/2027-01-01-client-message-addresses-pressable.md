# 2027-01-01: a web address in a message could not be pressed on the client link

A reference link sent in a message showed as plain words, so the client had to select and copy it.
On client links, web addresses in the message column and in the Notes window can now be pressed.
They open in a new tab and send no referrer, because a client link carries its key in the address.
Everything else stays plain words. Staff pages are unchanged.
Check: `test/client-computer-pages-browser.js`.
