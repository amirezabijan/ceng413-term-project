# Requirement, sprint and test tracker

CENG413 term project, Istanbul Okan University. Amirreza Bizhaniaval, 220218360, individual project.

A manager, a business analyst and a QA analyst share one picture of a project. When a test step
fails, the requirement and the sprint turn red on everybody's board within about three seconds.
Sign in with a role and a password; a light at the top shows that the server and database are healthy.

**Live on VibeHub:** https://amirreza-tracker.okan-uni.atptech.services (sign in with a role and the course demo password).

![The sprint board with one requirement waiting, one failed and one verified](docs/images/board.png)

| Read this | To learn |
|---|---|
| [docs/REPORT.md](docs/REPORT.md) | The complete project report |
| [docs/presentation.pptx](docs/presentation.pptx) | The presentation, 5 slides |
| [docs/DESIGN.md](docs/DESIGN.md) | Design decisions and the options I did not choose |
| [docs/AI-LOG.md](docs/AI-LOG.md) | How AI was used |

## Run it

You need Docker.

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:8080 and sign in: choose a role and type the `LOGIN_PASSWORD` from your `.env`.
An example project is already there. Two tabs can be signed in with two different roles.
Stop with `Ctrl+C`. Your data stays. `docker compose down -v` also deletes the data.

## Try the main idea

1. Open **Campus Library App**, then **Sprints**, then **Sprint 2**. Keep this window open.
2. Open the same address in a second window and sign in as **QA analyst**.
3. In the second window open **Search by author**, set one step to **Fail** and save.
4. Look at the first window: the requirement moves to **Failed** by itself.

## Check it

```bash
npm ci
./pipeline.sh          # all six checks; the test stage starts its own database in Docker
./pipeline.sh lint     # only one check
```

| Stage | Tool | Question |
|---|---|---|
| lint | ESLint | Are there mistakes or unused code? |
| test | Node test runner | Does it follow the rules? At least 80% of lines must run. |
| sast | eslint-plugin-security | Does our code contain risky patterns? |
| secrets | secretlint | Did a key or password get into the files? |
| deps | npm audit | Do our libraries have known problems? |
| docker | two rules | Is the base image version fixed? Is the user not root? |

Load test with 5,000 requirements (separate app on port 8081, results in [docs/LOAD-TEST.md](docs/LOAD-TEST.md)):

```bash
./scripts/load-test/run.sh
```

GitHub Actions runs the same script on every push, then builds the image and starts it
([.github/workflows/ci.yml](.github/workflows/ci.yml)).

## Where things are

| Path | What it does |
|---|---|
| `src/status.js` | **The core rules.** Results in, status out. Start here. |
| `src/schema.sql` | The database tables |
| `src/store.js` | Reads tests and requirements and adds their status |
| `src/routes/` | The API, one file per subject |
| `src/http.js` | Role check and input checks |
| `src/app.js`, `src/server.js` | Puts everything together, starts and stops the program |
| `src/db.js`, `src/seed.js` | Database connection, example data |
| `public/` | The web pages: plain HTML, CSS and JavaScript |
| `tests/` | 13 tests of the rules, 14 tests of the whole server |
| `k8s/app.yaml` | Kubernetes: 2 copies, health checks, limits |

## Settings

All settings are environment variables. There is no password in the code or in the image.

| Name | Meaning |
|---|---|
| `DATABASE_URL` | Address of the PostgreSQL database, required |
| `PORT` | Port to listen on, default 8080 |
| `SEED_DEMO` | `true` adds the example project if the database is empty |
| `LOGIN_PASSWORD` | Sign-in password, the same for every role, required to sign in |
| `SESSION_SECRET` | Long random text that signs the sign-in tickets; the same for every copy |

`GET /healthz` says if the program is alive. `GET /readyz` says if it can also reach the database.
