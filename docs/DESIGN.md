# Design: requirement, sprint and test tracker

**Why:** a manager, a business analyst and a QA analyst need one shared picture of
what must be built, what is in this sprint, and what has been proven to work.

**Goals:** all five feature blocks of the brief (FR-01 to FR-24), status that is
calculated and never typed in, published on VibeHub, every line explainable.

**Not goals:** passwords and user accounts, file uploads, AI features (all optional in the brief).

## Approaches considered
| Approach | For | Against |
|---|---|---|
| **Node.js + Express + PostgreSQL, plain JavaScript pages (chosen)** | Same language as HW-2, two libraries, no build step | Screens are written by hand |
| React front end + API | Popular, rich components | Build step and much more code to explain |
| Go, like the sample prompt | Very small image | A new language to learn in nine days |

## Decisions
- **Status is never stored.** It is calculated from the latest run on every read, so it cannot become out of date.
  One exception: when a sprint is completed, its final statuses are saved once, like a photo, so later test runs do not change its history.
- **A test case belongs to one requirement.** This keeps the chain epic -> requirement -> test -> step -> result a simple tree.
- **A requirement is in at most one open sprint.** Completed sprints are frozen, so history stays true.
- **Editing the steps of a test makes its old result invalid.** The test must be run again.
- **A run keeps a copy of the step text,** so old runs still make sense after an edit.
- **The board asks the server every 3 seconds.** No open connections, so any number of app copies works.
- **Sign-in gives a signed ticket.** The role is read from the ticket (`src/auth.js`), not from the browser. No sessions are stored, so any number of app copies work, as long as they share `SESSION_SECRET`.
