# Hiring: a rejected applicant who returns is reported, and the list is not cut at 100

- **Why:** the owner approved two fixes after the hiring check. Someone marked "not moving forward" who sent the form again stayed rejected with no alert. The review list showed only the newest 100 applications per role.
- `hiring-apply` now raises the new-application alert for that person, saying they applied again, at most once a day. Their status is not changed.
- The list and the function's ceiling are now 1000 (the database API's own row ceiling).
- **Known and left:** past 1000 applications in one view the list would need paging.
- Guards: `test/hiring-applications-contract.js`. Undo: revert the merge.
