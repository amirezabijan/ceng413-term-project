# Load test: 5,000 requirements

**Question:** the app worked well with the small demo. Does it still work when a project is big?

**How:** `./scripts/load-test/run.sh` starts a *separate* database and app on port 8081
(the real app and its data are not touched), with the same limits as `compose.yaml`:
0.5 CPU and 256 MB memory. `seed.sql` fills it with:

- 5,000 requirements in 50 epics
- 10,000 tests with 30,000 steps
- 20,000 test runs with 60,000 step results (about 1 in 10 latest runs failed)
- a sprint with 1,000 requirements and a normal sprint with 30

Then `measure.mjs` asks each page 10 times and takes the median, and finally lets 20 people open
the same board at the same moment (the board refreshes every 3 seconds, so this is realistic).

## Results (22 Dec 2026, on my laptop)

| Page | Before the fix | After the fix |
|---|---|---|
| Board, sprint with 30 requirements | 406 ms | **7 ms** |
| Board, sprint with 1,000 requirements | 472 ms | **58 ms** |
| Sprints list | 499 ms | **38 ms** |
| Requirements page (all 5,000, 3.2 MB) | 526 ms | **223 ms** |
| Tests page (all 10,000, 1.9 MB) | 180 ms | 163 ms |
| One test / its history / save a result | 4 / 4 / 22 ms | 5 / 4 / 18 ms |
| 20 people open the board of 30 at once | 9.3 s | **0.13 s** |
| 20 people open the board of 1,000 at once | **error 500** | 1.6 s, no errors |

Memory used by the app: about 56 MB of 256 MB.

## What was wrong

1. The board needs the status of 30 requirements, but it calculated the status of **all 5,000**
   in the project and then threw most of them away. The sprints list did the same.
2. To find the tests of a requirement, the code searched the **whole list of 10,000 tests** again
   for every requirement: 5,000 x 10,000 = 50 million checks.
3. Node.js does this work on one thread, so while one request was busy the others waited.
   With 20 big boards at once, the wait for a database connection passed 5 seconds and the app
   answered error 500.

## The fix

- `requirementsOfProject` and `testsOfProject` (`src/store.js`) take an optional list of requirement
  ids. The board, the sprints list and "complete sprint" ask only for the requirements in the sprint.
- The tests are grouped by requirement **once** with `Map.groupBy`, so finding them is one lookup.
- The board looks up requirements in a `Map` instead of searching an array.

No results changed: the same 27 tests pass and the demo board shows the same statuses.

## What is still a limit

The requirements and tests pages send everything at once. 5,000 requirements are 3.2 MB and
0.2 s, which is fine; with 50,000 they would need pages ("show 100 at a time").
