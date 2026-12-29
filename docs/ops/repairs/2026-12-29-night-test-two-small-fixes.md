# Night test: phone Today no longer says "All clear" over posts with no day, and the Workload week title reads normally

Why: the night test of 29 Dec found the phone Today headline saying "All clear" while the computer said "2 to clear"
(both were finished posts with no date), and the Workload week title reading "4 Jan – 8, 2027".

What changed: with nothing else to do, the phone headline now says "N posts need a day". The week title is
"4 – 8 Jan 2027" (two months: "28 Dec – 1 Jan 2027").

Left: nothing.

Tests: workload-calm-off-browser (golden title string updated to the new order), phone-new-browser, workload-plan-source.

Undo: revert the merge.
