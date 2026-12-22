# Project report: requirement, sprint and test tracker

CENG413 term project, Istanbul Okan University, December 2026
Amirreza Bizhaniaval, 220218360, individual project

## 1. The problem

In a software team, different people know different parts. The manager knows the plan, the business
analyst knows what the product must do, and the QA analyst knows what was tested. When somebody
asks "is this finished?", each person gives a different answer.

This product gives one answer, based on test results and not on opinions.

## 2. What it does

| Role | Work in the product |
|---|---|
| Manager | Creates the project, the main requirements (epics) and the sprints |
| Business analyst | Writes the requirements under each epic, with acceptance criteria |
| QA analyst | Writes tests with ordered steps, runs them and records the result |

Everything is connected in one chain: **epic → requirement → test → step → result**. From a red
requirement you can follow the chain to the exact step that failed.

![Requirements under their epics](images/requirements.png)

## 3. The core rule

A person never types a status. The program works it out ([src/status.js](../src/status.js)):

| If | Then |
|---|---|
| Any step of a test failed | The test failed |
| All steps passed | The test passed |
| All tests of a requirement passed | The requirement is verified |
| Any test of a requirement failed | The requirement failed |
| Some tests have not run yet, or there are no tests | The requirement is waiting for tests |

Three cases the brief does not describe, and what I decided:

- **A requirement without tests is "waiting".** Nobody has proven it, so it must not look verified.
- **"Failed" wins over "not run".** One failure is already enough to know there is a problem.
- **If the steps of a test change, the old result stops counting.** It was a result for other steps.
  The old run stays in the history.

## 4. Features

The brief gives five blocks of features with their number ranges. The text for each single number
below is my own reading of those blocks.

| No. | Feature | Where |
|---|---|---|
| FR-01 to 03 | Create, edit, archive and restore a project | `routes/projects.js` |
| FR-04 | Epics with high, medium or low priority | `routes/projects.js` |
| FR-05, 06 | Create a requirement with acceptance criteria; edit or delete it | `routes/requirements.js` |
| FR-07 | Filter by epic, status and words | `routes/requirements.js` |
| FR-08 | See the tests linked to a requirement | `store.js` |
| FR-09, 10 | Create a test for a requirement, with ordered steps | `routes/tests.js` |
| FR-11 to 13 | Edit, copy and delete a test | `routes/tests.js` |
| FR-14 | Create and edit a sprint | `routes/sprints.js` |
| FR-15, 16 | Add and remove requirements | `routes/sprints.js` |
| FR-17 | States: planned, active, completed | `routes/sprints.js` |
| FR-18, 19 | Set a result for each step; add tester, note and a link to evidence | `routes/tests.js` |
| FR-20, 21 | Calculated status of tests and requirements | `status.js` |
| FR-22, 23 | Sprint board with progress that updates itself | `routes/sprints.js`, `public/js/sprints.js` |
| FR-24 | History of all runs of a test | `routes/tests.js` |

Optional part: sign-in with a role and a password (`src/auth.js`). The server answers with a signed
ticket (HMAC) that holds the role and is valid for 8 hours. Every API request needs the ticket (else 401),
and the role is read from it, so it cannot be faked; a role that is not allowed gets 403. After 5 wrong
passwords in a minute, that address must wait. The password and the signing key are environment
variables, never in Git. Limit: one shared password, no personal accounts (see section 8).

![Running a test step by step](images/run-test.png)

**The interface.** Plain HTML, CSS and JavaScript, with no framework and no files from other sites
(the security header allows only the app's own files). It uses a light "glass" style: see-through
panels over a soft colour background. While a page loads, a thin bar moves at the top and the first
visit shows grey placeholder shapes; pages slide in gently. A light in the header shows "All systems
normal": every 20 seconds it asks `/readyz`, the same health check Kubernetes uses, so a database
problem is visible at once. Animations are switched off for people who ask their system for less motion.

## 5. How it is built

```mermaid
flowchart LR
  B[Browser<br>plain HTML, CSS, JavaScript] -- asks every 3 seconds --> A1[App, copy 1<br>Node.js + Express]
  B --> A2[App, copy 2]
  A1 --> D[(PostgreSQL)]
  A2 --> D
```

- **The app is stateless.** It keeps nothing in its own memory or on its own disk. If a copy stops,
  another copy continues. All data is in PostgreSQL.
- **Only two libraries** are used in the app: Express (web server) and pg (database connection).
- **The board asks again every 3 seconds.** An always-open connection would be faster, but then each
  copy of the app would have to tell the other copies about changes. Three seconds is enough here.

### Database

```mermaid
erDiagram
  projects ||--o{ epics : has
  projects ||--o{ sprints : has
  epics ||--o{ requirements : has
  requirements ||--o{ test_cases : "is checked by"
  test_cases ||--o{ test_steps : "has ordered"
  test_cases ||--o{ test_runs : "was run as"
  test_runs ||--o{ step_results : has
  sprints ||--o{ sprint_requirements : contains
  requirements ||--o{ sprint_requirements : "is planned in"
```

Two people can act at the same moment. For example, two managers could put one requirement into two
sprints. The database locks the requirement for a moment, so only one of them succeeds.

## 6. Engineering rules of the course

| Rule | How it is done |
|---|---|
| Stateless, data in a database | PostgreSQL. Tested with two copies on Kubernetes. |
| Non-root user, fixed base image | User 1000, `node:22.24.0-alpine3.24` |
| Settings from the environment | `DATABASE_URL`, `PORT`, `SEED_DEMO`, `LOGIN_PASSWORD`, `SESSION_SECRET`. Passwords are secrets, not in the code. |
| Health endpoint | `/healthz` (alive) and `/readyz` (can reach the database) |
| Resource limits | At most half a CPU and 256 MB of memory |
| Tests and pipeline with security checks | Six stages in `pipeline.sh`, the same on a laptop and on GitHub |
| README and AI log | [README](../README.md), [AI log](AI-LOG.md) |

### Deployed on VibeHub

The app runs on the course platform VibeHub: https://amirreza-tracker.okan-uni.atptech.services

VibeHub builds the image from this GitHub repository with my Dockerfile, then runs its own checks:
secret scan, code scan (SAST), library scan (SCA), image scan, SBOM and a quality gate. The first
release (20261222.1, 22 Dec 2026) passed all of them with **no findings**. VibeHub gives the app its own
PostgreSQL and passes the address in `DATABASE_URL`; it uses my `/healthz` and `/readyz` checks.
The sign-in password is stored there as a secret.

## 7. Testing

There are **33 automated tests**: 13 for the core rules, 4 for the sign-in tickets, and 16 that send
real requests to the server with a real PostgreSQL database. They run 98% of the lines in `src` (the start file `server.js` is
not counted).

I also checked that the checks work. With a risky line, a fake key, an unpinned image and a root user
added on purpose, the right stages turned red. With the core rule broken on purpose, two tests failed.

| Checked by hand | Result |
|---|---|
| Full demo in a real browser with two windows | The other board changed by itself, in under 4 seconds |
| Containers removed and created again | All data was still there |
| Database stopped, then started | The app answered 503, then worked again without a restart |
| Two copies on a local Kubernetes cluster | Both ready; the example project was added only once |
| One of the two copies stopped during 60 requests | All 60 requests were answered |
| Phone-size screen | No page is wider than the screen |

The Kubernetes test found a real mistake: if the database started later than the app, the example
project was never added, because the app tried only once. Now it tries again every 3 seconds.

## 8. Limits

- **One shared password for all roles.** Anyone who knows it can sign in as any role, and the app
  does not know *who* the person is (the tester types a name). Before real use: one account per person,
  with stored password hashes. The wrong-password limit is kept in memory, so it counts per app copy.
- **Evidence is a link,** not an uploaded file.
- **A test belongs to one requirement.** If one test should check two requirements, it must be copied.
- **Measured with 5,000 requirements** (10,000 tests, 20,000 runs; `scripts/load-test/run.sh`, results in
  `docs/LOAD-TEST.md`). The first run found a real problem: the board and the sprint list calculated the
  status of every requirement in the project, and matched tests to requirements by searching the whole
  list each time. 20 people opening a big board at once got error 500. After the fix a board of 30
  answers in about 7 ms. The requirements page still sends all 5,000 at once (about 3 MB, 0.2 s);
  with much more data it would need pages.

## 9. What comes next

1. Personal accounts, with a role for each person in each project.
2. Uploading screenshots as evidence.
3. A message to the team when a requirement turns red.
