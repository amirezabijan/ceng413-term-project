# AI use log

The course asks: which tool, for what task, what I changed, and one mistake it made.

**Tool:** Claude Code (model Claude Opus 5.5), 13 December 2026.

## What the AI did

| Task | Result |
|---|---|
| Read the project brief and the Week 7 and 8 material | List of requirements for the project |
| Proposed the design, which I approved | `docs/DESIGN.md` |
| Wrote the code, the tests and the Docker, Kubernetes and pipeline files | `src`, `public`, `tests`, `k8s`, `pipeline.sh` |
| Tested the app in a browser, in Docker and on Kubernetes | Report, section 7 |
| Wrote the first version of the report, README and slides | `docs`, `README.md` |
| 22 Dec: deployed on VibeHub (project request, PostgreSQL, settings, first release, web address) | VibeHub |
| 22 Dec: new glass design, loading bar and skeleton, sign-in page, live system-status light in the header | `public/style.css`, `public/js/main.js` |
| 22 Dec: added sign-in with a role and a password (signed ticket, wrong-password limit, 6 new tests) | `src/auth.js`, `public/js/main.js` |
| 22 Dec: wrote a load test with 5,000 requirements, found the slow board and the error 500, fixed them | `scripts/load-test`, `docs/LOAD-TEST.md` |

## Mistakes the AI made, and how they were found

1. **The example project was missing on Kubernetes.** The app tried to reach the database only once
   at the start. If the database was slower, the app never tried again. Found by running it on
   Kubernetes and reading the logs. Fixed in `src/server.js`.
2. **The word "false" appeared on the board.** One part of the page did not skip empty values.
   All API tests were green; only looking at the page in a browser showed it.
3. **Two browser tabs shared one role.** Changing the role in one tab also changed it in the other.
   Fixed by keeping the role per tab in `public/js/api.js`.

## What I changed myself

<!-- AMIRREZA: write here what YOU changed or decided, in your own words, before you submit. -->

_To be completed._

## Secrets

No password or key was given to the AI or saved in this repository. The pipeline checks this on
every push.
