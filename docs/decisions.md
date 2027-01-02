# Decisions

Why the project is the way it is: what was decided, what was rejected, and what it costs. The behaviour itself is described in [requirements.md](requirements.md), and its rule IDs are used here.

**Status (2027-01-02):** the repository checks and the login are in place. The rest of the till is designed but not built yet, so decisions about it may still change.

**How to use this file**
- Add every new decision here, in the section it belongs to, with the next free ID.
- Do not delete a decision that changes. Mark it "Replaced by D-xx" and add the new one.

## Scope

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-01 | Few features, built with care | Handling money correctly is the hard part | Card payments, reports | Less to show on screen |
| D-02 | Cashier role only. Manager comes later | The manager side is almost a second system: users, permissions, reports | Both roles now | Cashiers, catalog and assigned float are fixed data |
| D-03 | Include login, ticket printing and three languages. If time runs short, drop languages first, then printing | They make the till realistic | Leaving them out | More work. Login affects almost every route |
| D-44 | The screen starts in English only, with no language selector. Dutch and French are added if there is time (D-03) | Languages are the first thing to drop, and a selector with one option is useless | Showing the selector now. Saving the language in the browser before there is a second one | `LANG-1`, `LANG-2` and `LANG-3` are pending. The screen already chooses its text by error code, but does not translate it yet |

## Login

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-04 | Log in with cashier ID and password (`AUTH-3`) | One identifier, the same one recorded in shifts and voids | Separate username. PIN, which is easier to guess | The ID cannot change without affecting records |
| D-05 | 5 failed attempts block that cashier ID for 5 minutes (`AUTH-4`) | Slows down password guessing | Blocking by IP address: tills in one station may share it | Someone can block a colleague on purpose |
| D-06 | A new login replaces the previous session (`AUTH-5`) | A closed browser does not lock the cashier out | Refusing the second login | A session in use can be ended from another place |
| D-36 | The session is stored in the database. The cookie holds only a random code (`AUTH-5`, `AUTH-13`) | A session can be ended at any moment, and a made-up code matches nothing | JWT: it stays valid until it expires, unless the server also checks the database, which removes its advantage | One database lookup per request |
| D-37 | A blocked login has its own error, with the time left (`AUTH-4`) | The cashier knows what is happening and when to try again | The same error as a wrong password | An attacker also knows when to try again |
| D-45 | A login must be sent as JSON, with at most 4096 bytes. Anything else is an invalid request (`AUTH-18`, `API-1`) | Another website cannot log the cashier's browser in, and a huge body cannot fill the memory. The longest valid login is about 2.5 KB | A token against requests from other websites: more code for the same protection. Separate 413 and 415 errors: the screen would treat them all the same | A later route that needs a larger body must change the limit |
| D-38 | A session lasts a fixed 12 hours (`AUTH-6`) | It covers a working day and always ends | Extending it with use: a stolen session could last forever | It can expire in the middle of work. The open shift is recovered at the next login (`AUTH-7`) |
| D-39 | Demo cashiers are loaded with a command, `npm run db:seed`, which uses the password function of the login. Each test creates its own cashier and calculates the hash by itself. Both follow the format in D-41 (`AUTH-3`) | Repeatable, and a cashier blocked in one test does not affect another. The tests do not depend on the code they check | A route or screen to create them, which is a manager task. Tests that reuse the login's password function | Adding a cashier means running a command. The demo passwords are public. The hash calculation is written twice |
| D-41 | Fixed collection names and stored formats, described below (`AUTH-15`, `AUTH-17`) | The login, the seed and the tests must read the same data | Leaving them to the implementation: the tests could not prepare or check data | The tests know internal details, so changing the format means changing them |
| D-43 | The block is decided when the result of the password check is written, not before the check (`AUTH-4`, `AUTH-12`) | If 100 attempts arrive together, all of them pass an earlier check. The write is atomic, so only 5 get the wrong password answer and the rest are blocked, even if one of them is right | Counting the attempt as a failure before the check, and removing it if the password is right: it could block someone who typed the right password | In a burst, passwords are checked for attempts that end up blocked |

**What the login stores (D-41)**

| Collection | Fields |
|---|---|
| `cashiers` | `_id` (cashier ID), `name`, `passwordHash` |
| `sessions` | `_id` (cashier ID), `codeHash`, `expiresAt` |
| `loginAttempts` | `_id` (cashier ID as typed), `failures`, `expiresAt` |

- `_id` is unique, so the database itself allows only one session per cashier.
- `expiresAt` is a date. In `loginAttempts` it is 5 minutes after the last counted failure. The ID is blocked when `failures` is 5 or more and that date has not passed.
- A MongoDB index on `loginAttempts.expiresAt`, with `expireAfterSeconds: 0`, deletes expired counts. It can take a minute or more, so the code must also compare the date.
- An index on `sessions.codeHash`, because every request looks for its session by that field.

`passwordHash` is `scrypt$16384$8$5$<salt>$<hash>`:

- Algorithm: `scrypt`, with N=16384, r=8 and p=5. They are stored in the text, so old hashes still work if the values change one day.
- Salt: 16 random bytes, different for each cashier.
- Hash: 32 bytes.
- Salt and hash are encoded as base64url without padding. The password is read as UTF-8, exactly as received.

`codeHash` is the SHA-256 of the session code, in lowercase hexadecimal. The code is 32 random bytes encoded as base64url, and the hash is taken from that text. A fast hash is enough because nobody can guess such a code. Passwords can be guessed, so they need a slow one.

## Money and cash control

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-07 | Whole cents, calculated by the server (`MONEY-1`, `MONEY-2`) | Decimals lose precision, and the browser cannot be trusted with prices | Decimal amounts. Totals sent by the screen | Amounts must be formatted for display |
| D-08 | Round only the total, and store both totals (`MONEY-3`) | It is the Belgian rule for cash | Rounding each line | Two totals to explain |
| D-09 | Blind count (`CLOSE-1`) | The cashier cannot adjust the count to match | Showing the expected cash | It can still be worked out by adding up the sales |
| D-10 | Show the assigned float, let the cashier change it, and record the difference (`OPEN-3`, `OPEN-5`) | Quick to use, and missing cash leaves a trail | An empty field. A fixed amount | It can be confirmed without counting |
| D-11 | Closing is final (`CLOSE-5`) | Reopening would make the count meaningless | Reopening shifts | Late mistakes wait for the manager role |
| D-12 | Void the whole sale and sell again (`VOID-2`) | No price differences to calculate | Editing tickets | One wrong ticket means redoing the sale |

## Data and concurrency

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-13 | Sales in their own collection, written in transactions | Sales have their own life: they are searched, voided and printed. The shift does not grow with each sale | Sales inside the shift document: simpler, with no transactions | MongoDB must run as a replica set, and conflicts must be retried |
| D-14 | A sale also writes to the shift (`CLOSE-6`) | See below | Only checking that the shift is open | Sales of one shift are processed one at a time |
| D-15 | One idempotency key per sale, unique within the shift (`SALE-6`) | A lost response or a double click must not charge twice | Blocking retries | Each request must be stored and compared |
| D-16 | The API can find the cashier's open shift | The screen recovers after a reload, from any browser | Keeping the shift ID in the browser | One more route |
| D-34 | An unconfirmed sale can be retried or voided by its key, and blocks the till until it is resolved (`SALE-10` to `SALE-17`) | The cashier cannot know whether a request with no answer was recorded. The server can, and the unique key decides which request wins if the sale and the void arrive together | Discarding it on the screen and checking the list by hand. Looking up the sale without cancelling the key: the original request could still arrive later | One more route, and the pending sale is kept in the browser. It holds no password, session or customer data, and the server validates everything again. Only the screen can block closing the shift: if the request never arrived, the server does not know there is a pending sale |
| D-35 | No warning when two sales in a row are identical | This is common at a ticket counter, and cashiers would learn to ignore it | Asking for confirmation | A sale entered twice by mistake is not detected, and has to be voided |
| D-48 | Opening a shift sends the cashier shown on the screen, only to compare it with the session (`OPEN-6`) | All tabs share one session. Without this, a shift could be opened for a cashier who is not at the till. Later requests are already safe, because they name a shift and `AUTH-8` rejects the wrong one | Asking for the session again just before opening: it can still change in between | One more field and one more error |
| D-49 | The server returns the assigned float together with the current shift (`OPEN-2`, `OPEN-3`) | The screen gets everything it needs in one request, and the amount is defined in one place | Writing the amount in the screen: the manager role will set it later | The screen must wait for that answer before proposing an amount |
| D-50 | Repeating the close with the same count returns the same balance (`CLOSE-7`, `CLOSE-9`) | After a lost answer, the cashier can retry without knowing whether the shift was closed | Always an error: it needs another request just when the connection fails. Always the balance: a different count would be ignored without warning | The server compares the count with the stored one |
| D-51 | The browser stores the ID of the shift being closed (`CLOSE-10`) | After a reload there is no open shift to find, and the cashier would not see the balance. D-34 does the same for a pending sale | Returning the last closed shift from `/shifts/current`: the server would have to remember whether the cashier has seen it | It only works in the same browser. In another one the balance is not shown, but it is still stored in the server. An open shift is still found through the server (D-16) |
| D-52 | One document per shift in `shifts`, with a unique index on `cashierId` that only covers open shifts (`OPEN-1`) | The database refuses a second open shift, even if two requests arrive together, and allows any number of closed ones | Checking for an open shift before inserting: two requests can both find none | The code has to recognise the duplicate key error |
| D-53 | The expected cash is stored when the shift opens, and never returned while it is open (`CLOSE-1`) | Each sale will add to it in the same document that the close writes to (D-14) | Adding up the sales when closing | Answers are built field by field, so the stored amount is never returned by accident |
| D-54 | The final difference is stored in the same write that closes the shift (`CLOSE-3`) | The balance stays exactly as the cashier saw it | Calculating it on every read | One stored value that could be worked out from two others |

**Why a sale writes to the shift.** Suppose a sale only reads the shift to check that it is open:

1. The sale reads the shift: open.
2. The close adds up the sales and marks the shift as closed.
3. The sale is inserted.

Both succeed, and the closed shift has a sale that its expected cash does not include. A transaction alone does not prevent this, because the two operations write different documents and do not conflict. When the sale also adds its amount to the shift, both write the same document, so one of them has to wait or fail.

## Tickets

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-17 | A sale has a separate list of complete tickets, each with its own ID (`TICKET-2`) | Ready for the PDF, and for handling single tickets later | A list of IDs inside each sale line | Name and price are repeated, and tickets must match the lines |
| D-18 | The server generates the PDF | The API can enforce `TICKET-4` and `TICKET-5`, and tests can check it | Generating it in the browser, where only the screen applies the rules | One more route, a PDF library, and a record of the first print |
| D-19 | One page per passenger, with the receipt at the end (`TICKET-1`, `TICKET-3`) | Each passenger can carry their own ticket | One document with quantities | Longer PDFs |
| D-20 | Tickets are valid on the day of the sale, with no stock (`SALE-5`) | A ticket is not tied to a seat | Advance purchase | Nothing can be sold for another day |

## Contract and tests

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-21 | Agree on the contract before the code, one feature at a time | Screen and API can be built in parallel, and each change is small enough to review | Designing the whole API first | More pull requests, and earlier parts may need changes |
| D-22 | Prism serves the mock, and its proxy compares the real API with the contract | The contract is checked by a tool, not by eye | Manual comparison | The mock keeps no state |
| D-40 | The screen always calls `/api`. Next.js forwards it to the mock only when `API_MOCK=1` is set | The same screen code works with the mock and the real API, and nobody uses the mock without knowing | Calling the mock on its own port, where the browser treats it as another origin. Forwarding in every development environment | One variable to remember. It is meant for `npm run dev`. `npm run build` fixes its value in the built app, so it must not be set there |
| D-23 | Acceptance tests use HTTP and a real database | They cover transactions and indexes, which a fake would hide | A fake database | Slower tests |
| D-24 | AI may write acceptance tests, only with the maintainer's consent, and never the agent that implements the feature | AI suggests cases. The maintainer decides what is missing, what is doubtful and what gets implemented. If the same agent wrote the test and the code, one misunderstanding could be in both, and the test would still pass | Writing them only by hand | More coordination |
| D-42 | **Replaced by D-47.** The acceptance tests are merged before the feature. CI runs them from the start in their own job, `acceptance`, which becomes a required check once the login is merged | The tests are reviewed before the code exists, and the login pull request cannot change them without the `spec-change` label | Tests and login in one pull request. Adding the job later: that pull request would need the label, which also allows changing the tests | The job is red until the login exists. Until it is required, nothing stops merging the login with it red |
| D-47 | Each feature is built in its own branch, such as `feature/shift`. First its contract and acceptance tests are merged there, then the code. The branch reaches `main` when everything is green | `acceptance` is a required check in `main`, so failing tests cannot wait there. Code pull requests still need no label, so `spec-guard` stops them if they change a test | Making `acceptance` optional during each feature: `main` stays red, and nothing reminds us to require it again. Everything in one pull request: its label would also allow changing the tests | One more pull request, with the label. In the feature branch GitHub does not require green checks, so the maintainer has to look at them |

## Agent control

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-25 | Changes to protected files need the `spec-change` label | Instructions can be ignored. A required check cannot be skipped by accident | Relying on `CLAUDE.md` | One more step in those pull requests |
| D-26 | `spec-guard` runs on `pull_request_target`, allowed for that workflow only | It uses the version in `main`, so a pull request cannot rewrite its own check | `pull_request` | A risky event: the workflow must never run code from the pull request |
| D-27 | A push, a reopening or a new base branch removes the label | The label approves one exact set of changes | A permanent approval | The label has to be added again |
| D-28 | `main` only accepts pull requests with green checks, with nobody exempt and no approvals required | GitHub does not let authors approve their own pull requests | Requiring one approval | The review depends on the maintainer's discipline |
| D-29 | Lint ignores `eslint-disable` comments | They would silence a rule without touching a protected file | Allowing exceptions in the code | A justified exception means changing the configuration |

## Tools

| ID | Decision | Why | Rejected | Cost |
|---|---|---|---|---|
| D-30 | TypeScript 6 and ESLint 9 | The lint plugins do not support newer versions yet | TypeScript 7, ESLint 10 | An upgrade is pending |
| D-31 | MongoDB native driver | The filters and transactions that protect the money stay visible | Mongoose | More code for validation and types |
| D-32 | Tailwind CSS with no component library | There are few screens | A component library | Basic components are built by hand |
| D-33 | MongoDB as the database | The maintainer knows it well and time is limited. It has the transactions and unique indexes the till needs | PostgreSQL, a natural fit for shifts, sales and money | Relations between shifts and sales are enforced by the code, not the database. For a real till with reporting, PostgreSQL should be reconsidered |
| D-46 | Node runs the `db:seed` command directly from TypeScript | Node 22.18 and later can do it, so nothing else is installed | `tsx`, one more dependency | The seed and the project files it imports must write the `.ts` extension and cannot use `@/` |

## Known limits

- Agents run on the maintainer's computer and could reach their credentials. A separate account for agents would be stronger.
- An administrator can turn off the protection of `main`.
- Many logins at the same time make everyone wait, because checking a password is slow on purpose: 300 at once took about 11 seconds. Proposed solution: limit how many passwords are checked at once and how many can wait, and reject the rest immediately. The contract must first define that answer.
- The session cookie is `Secure` only if the app knows the site uses HTTPS. Behind a proxy, the proxy must send `X-Forwarded-Proto: https`.
- Only review catches code written to detect and fool the tests.
