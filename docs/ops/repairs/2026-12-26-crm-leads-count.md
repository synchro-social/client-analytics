# Visual and List count the same leads

- **Seen 26 Dec 2026:** Visual said 367 leads, List 366.
- **Why:** two people are in Leads twice, once as a client. The list shows them once; the picture counted both entries. One person with a typed-in nonsense name but a real address was hidden in the picture only.
- **Now:** the picture follows the list's rule (same first and last name, one of them a client, no call coming up), and what happened on the second entry moves to the client's story. The person who was hidden is shown in both: a data row in `crm_hub_facts`, changed after the release.
- Guard: `test/crm-hub.js`. Undo: revert the merge.
