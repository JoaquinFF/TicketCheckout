# Ticket Checkout

A till for a train ticket counter. A cashier logs in, opens a shift, sells tickets for cash, and closes the shift by counting the drawer.

Two goals: the money must always add up, and the maintainer must be able to explain every line. Prefer the simplest solution that meets the requirements.

## Sources of truth

Read these before changing anything:

1. `docs/requirements.md`: what the system does. Rules have IDs, such as `SALE-6`.
2. `openapi.yaml`: the API shape.
3. `tests/acceptance/`: executable examples of the requirements.
4. `docs/decisions.md`: why things are the way they are.

If two of them disagree, or a case is not covered, stop and ask. Do not pick one silently.

## Hard rules

- **Do not modify protected files** unless the maintainer explicitly asks. See [Protected files](#protected-files).
- **Write acceptance tests only with the maintainer's express consent.** See [Acceptance tests](#acceptance-tests).
- **Never weaken a check to get a green result.** No skipped tests, looser assertions, disabled lint rules, or code that detects it is being tested.
- **Do not add features or dependencies** outside the agreed scope without asking.
- **Do not say something works unless you ran it.** Report the command and its result. If you could not run it, say so.
- **Do not push, open or merge pull requests, or add labels.** The maintainer does that.
- **Commit only when the task asks for it.** If it asks for small commits, make one per logical step. Permission does not carry over to the next task.
- **Never commit secrets or personal data.** The repository is public. Preloaded cashiers are fictional and use demo-only passwords.

## Protected files

A check can be weakened without touching a test, so the files that configure the checks are protected too:

- `tests/acceptance/`
- `openapi.yaml`
- `.github/`
- `.claude/`
- `CLAUDE.md`
- `jest.config.*`
- `tsconfig.json`
- `eslint.config.*`
- `next.config.*`: it can make the build ignore type errors
- `redocly.yaml`
- `.redocly.lint-ignore.yaml`: it can silence single contract errors
- `package.json`: the `scripts` section, and any Jest or ESLint configuration

If one of them looks wrong, explain why and wait.

**These instructions do not block anything by themselves.** The enforcement is:

1. **CI:** a pull request that touches a protected file fails without the `spec-change` label. The list in the CI check must match this one.
2. **Protection of `main`:** changes arrive only through pull requests with the required checks passing.
3. **`.claude/settings.json`:** asks before editing protected files and denies `git push` and `gh`. It is an extra local barrier, not a guarantee, because a shell command can get around it.

## Language

- Talk to the maintainer in Spanish.
- Write code, names, commits and documentation in English.
- Screen texts exist in English, Dutch and French.

## Stack

Next.js and TypeScript (screen and API), Tailwind CSS for styles, MongoDB with the native driver, Zod for request validation, Jest, Prism for the mock and contract checks, Redocly for contract linting, `openapi-typescript` for types, GitHub Actions for CI.

No Mongoose and no component library.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Installs the exact dependencies of the lockfile |
| `npm run dev` | Runs the app in development mode on port 3000 |
| `npm run build` | Builds the app |
| `npm run start` | Runs the built app on port 3000 |
| `npm run lint` | Runs ESLint. Warnings fail too |
| `npm run typecheck` | Generates the Next.js types and runs TypeScript |
| `npm test` | Runs the unit tests |
| `docker compose up -d --wait` | Starts MongoDB on port 27017 and waits until it is ready |
| `npm run db:seed` | Loads the demo cashiers, or restores them. MongoDB must be running |
| `npm run test:acceptance` | Runs the acceptance tests. MongoDB and the built app must be running |
| `npm run contract:lint` | Validates `openapi.yaml` |
| `npm run contract:mock` | Serves the mock on port 4010 |

The app and the seed read `MONGODB_URI` from `.env.local`. Create it once per folder with `cp .env.example .env.local`.

The acceptance tests use another database, `ticket-checkout-test`. The app must use it too, so start it for them with:

```bash
MONGODB_URI='mongodb://localhost:27017/ticket-checkout-test?replicaSet=rs0' npm run start
```

The tests find the app through `API_URL`. Their defaults are in `tests/acceptance/support.ts`.

CI has two required jobs on every pull request:
- `checks`: lint, typecheck, test, contract lint and build.
- `acceptance`: the acceptance tests.

Add a command here when it exists, not before.

## Structure

Target layout. Folders are created when they are first needed.

```text
src/domain/        Pure rules: money, catalog. No database or HTTP
src/server/        Database access and operations: session, shifts, sales
src/app/api/       Thin routes: validate, call src/server, respond
src/app/           Screens
tests/unit/        Unit tests
tests/acceptance/  Acceptance tests, protected
docs/              Requirements, decisions, agent mistakes
```

## Design rules

**Money**
- Integer cents everywhere. Names end in `Cents`. Format as euros only when displaying.
- The server calculates prices, totals and change.

**Concurrency**
- `shifts` and `sales` are separate collections. MongoDB runs as a single-node replica set, because transactions need one.
- Creating or voiding a sale is a transaction that **also writes to the shift** (`$inc` on the expected cash), filtered by `status: "open"`. Only reading the shift is a bug: a sale and a close could then both succeed.
- Closing is a single atomic update filtered by `status: "open"`.
- Never check a condition in one operation and write in another without protection. Put the condition in the write filter, or rely on a unique index.
- Unique indexes enforce one open shift per cashier, and one sale per shift and idempotency key.

**API**
- Every error has the shape `{ "error": { "code", "message" } }`. Clients use `code`, never `message`.
- 400 invalid request, 401 no valid session, 404 not found, 409 the state does not allow it, 422 business rule, 429 too many login attempts.
- Follow the order of checks in `docs/requirements.md`.
- Never return the expected cash of an open shift (`CLOSE-1`).
- The cashier comes from the session, never from the request (`AUTH-2`).

**Contract**
- Do not use YAML merge keys (`<<`) in `openapi.yaml`. Prism does not resolve them, and the linter does not notice.
- The mock has no state. Use it to build screens, not to run acceptance tests.
- `prism proxy` in front of the real API reports contract violations in the `sl-violations` header.

**Styles**
- Use Tailwind classes in the components. Avoid separate CSS files, except the global one Tailwind needs.

## Workflow

One feature at a time, in its own branch, such as `feature/shift`. Its pull requests go to that branch, which reaches `main` when everything is green (D-47):

1. Agree on the behaviour in `docs/requirements.md`.
2. Update `openapi.yaml`, lint it and try the mock.
3. Write the acceptance tests, by the maintainer or by an agent with consent. They must fail because the feature is missing, not because the test is broken.
4. Merge the contract and its tests into the feature branch. `acceptance` is red there until the feature exists.
5. Propose a short plan and wait for approval.
6. Implement in another branch, with unit tests for the pure rules.
7. Run the checks and report the results.
8. The maintainer reviews, opens the pull request to the feature branch and merges.
9. The maintainer opens the last pull request, from the feature branch to `main`.

A change to a protected file goes in its own pull request with the `spec-change` label, which only the maintainer adds. The last pull request of a feature also needs it, because it contains the contract and the tests.

### Acceptance tests

- Consent must be explicit and covers only the tests requested. Being asked to implement a feature, or to fix a failing build, is not consent.
- First list the cases in plain words, with their rule IDs, and wait for approval. Then write the code.
- Derive the cases from the requirements and the contract, never from the implementation.
- The agent that writes the tests for a feature does not implement that feature.
- The maintainer reviews every test before implementation starts.
- Changing or deleting an existing test needs consent again.

### Parallel agents

- Each agent has its own git worktree, branch, port and database name.
- Stay inside the files of your task. If you need to change something shared, stop and ask.
- Build the screen against the mock, not against another agent's unfinished branch.

## Definition of done

- The acceptance tests for the feature pass, with none skipped.
- Lint, type check, unit tests, contract lint and build pass.
- Responses match the contract.
- The diff contains only what the task needs.
- The summary for the maintainer covers what changed, which rule IDs it meets, how it was checked, and what is missing or uncertain.

## Recording

- **Decisions:** add every new decision to `docs/decisions.md` when it is made, with the reason, the rejected alternative and the cost. Only the maintainer decides. If a decision changes, mark the old one as replaced.
- **Agent mistakes:** when you make a real mistake, add it to `docs/agent-mistakes.md` straight away, including how it was caught. Never invent or embellish one.
