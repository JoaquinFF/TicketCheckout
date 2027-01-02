# Requirements

What the ticket-counter till must do, and the rules it must follow. This document describes behaviour. The API shape lives in [`openapi.yaml`](../openapi.yaml).

Each rule has an ID so that tests, pull requests and decisions can refer to it.

## 1. Purpose

A cashier sells train tickets for cash at a station counter. The system must make sure that every sale is recorded once, that the change is right, and that any difference in the drawer is visible when the shift ends.

## 2. Terms

| Term | Meaning |
|---|---|
| Shift | The period in which one cashier is responsible for one cash drawer |
| Sale | One payment. It can include several tickets |
| Ticket | What one passenger travels with |
| Assigned float | The cash that should be in the drawer at the start |
| Opening float | The cash the cashier declares is really there at the start |
| Exact total | Sum of the ticket prices |
| Rounded total | Exact total rounded to 5 cents. This is what the customer pays |
| Expected cash | What should be in the drawer at the end |
| Counted cash | What the cashier declares at the end |
| Blind count | The cashier counts the drawer before seeing the expected cash |

## 3. Scope

**Current version, cashier only:**
- Log in and choose a language
- Open a shift
- Find tickets, sell them for cash and give change
- Generate the tickets as a PDF, and generate them again if printing fails
- See the sales of the shift, void a sale and refund it
- Close the shift by counting the drawer, then see the balance

**Later, manager role:**
- See cashiers and balances, filtered by date
- Create, change and remove cashiers and their station
- Create, change and remove routes, including what happens to tickets already sold
- Announce delays and disruptions on a route
- Set the assigned float of each till
- Approve voids, and refund sales of closed shifts

**Later, other:**
- Card payments
- Advance purchase for another day
- History of past shifts

**Not planned:**
- Reopening a closed shift, because it would weaken the final count
- Ticket stock, because a ticket is not tied to a seat

## 4. Main flow

```text
Log in + language -> open shift? -- yes --> Sell
                         |
                         no -> declare opening float -> Sell

Sell:   choose tickets -> rounded total -> cash received -> enough?
          no  -> ask for more
          yes -> record sale -> show change -> tickets PDF -> Sell
        void a sale -> give a reason -> refund -> Sell

Close:  count cash -> declare it -> expected cash and difference -> finish
```

## 5. Rules

### Login and session

- **AUTH-1** Every action except logging in requires a valid session.
- **AUTH-2** The cashier is taken from the session, never from the request data.
- **AUTH-3** A cashier logs in with a cashier ID and a password. Accounts are preloaded. Creating them is a manager task.
- **AUTH-4** After 5 failed attempts, that cashier ID is blocked for 5 minutes, even with the right password. The fifth failure gets the same answer as the previous ones, and the block starts there. Attempts during the block do not extend it. The cashier is told how long is left.
- **AUTH-5** A cashier has one session. A new login replaces the previous one, so a closed browser does not lock anyone out.
- **AUTH-6** A session expires 12 hours after login. Using it does not extend it.
- **AUTH-7** A cashier may log out with an open shift. The shift stays open and is recovered at the next login. The same applies when the session expires.
- **AUTH-8** A cashier cannot see or change another cashier's shifts or sales. They are reported as not found.
- **AUTH-9** An unknown cashier ID and a wrong password get the same error, and both count towards the block.
- **AUTH-10** The count of failed attempts goes back to zero after a successful login, or after 5 minutes without failures.
- **AUTH-11** A block does not end a session that is already open.
- **AUTH-12** Failed attempts that arrive at the same time all count.
- **AUTH-13** Logging out ends the session on the server. A copied cookie stops working.
- **AUTH-14** Code in the page cannot read the session cookie, and the browser does not send it from other sites.
- **AUTH-15** The database stores only a hash of the password and of the session code, never the originals.
- **AUTH-16** With an unknown cashier ID, the password is still checked against a fake hash, so the response time does not reveal which IDs exist.
- **AUTH-17** Counts of failed attempts are deleted automatically when they expire, including those of unknown IDs, so the database does not grow without limit.
- **AUTH-18** A login is accepted only if it is sent as JSON (`application/json`). Browsers do not let another website send that type without permission from the API, so it cannot log the cashier's browser in.

### API requests

- **API-1** A request body has at most 4096 bytes (4 KB). A larger one is an invalid request.

### Language

- **LANG-1** The screen is available in English, Dutch and French. The cashier chooses the language when logging in.
- **LANG-2** The API returns error codes. The screen translates them.
- **LANG-3** A fluent speaker reviews the Dutch and French texts before the project is shown.

### Money

- **MONEY-1** Amounts are whole euro cents, never decimals.
- **MONEY-2** Prices, totals and change are calculated by the server.
- **MONEY-3** The total is rounded to the nearest 5 cents. Individual lines are not rounded. Both totals are stored.

| Exact total ends in | Rounded to |
|---|---|
| 1, 2 | 0 |
| 3, 4, 6, 7 | 5 |
| 8, 9 | next 10 |

Belgian law requires this rounding only for cash totals above 5 cents. Every ticket in the catalog costs more than that.

### Opening a shift

- **OPEN-1** A cashier has at most one open shift.
- **OPEN-2** The assigned float is a fixed 100.00 euro until the manager role exists.
- **OPEN-3** The screen shows the assigned float. The cashier can change it to the cash that is really there.
- **OPEN-4** The opening float is mandatory. Zero is valid, a negative amount is not.
- **OPEN-5** The assigned float, the opening float and their difference are stored and appear in the final balance.
- **OPEN-6** When opening a shift, the screen sends the cashier it is showing. If the session belongs to another cashier, for example because of another tab, nothing is opened. The shift always belongs to the cashier of the session (AUTH-2).

### Catalog

- **CAT-1** The catalog is a fixed list of fictional routes, for example "Northgate - Lakeside".
- **CAT-2** The cashier can search and filter it on the screen.
- **CAT-3** A sale keeps a copy of the ticket name and price, so later catalog changes do not affect it.

### Selling

- **SALE-1** Selling requires an open shift.
- **SALE-2** The cash received must cover the rounded total.
- **SALE-3** Change = cash received - rounded total.
- **SALE-4** Every sale gets a unique ID, generated by the system.
- **SALE-5** Tickets are valid only on the day of the sale, in Brussels time.
- **SALE-6** Retrying is safe. Repeating the same request with the same key returns the existing sale instead of creating another one.
- **SALE-7** "The same request" means the same lines, in the same order, with the same cash received. The same key with different data is an error.
- **SALE-8** A retry works even if the shift was closed in the meantime. If the sale was voided, it is returned as voided.
- **SALE-9** Limits: 20 lines per sale, 50 tickets per line and 100,000.00 euro per amount.
- **SALE-10** While a sale is being sent, the screen does not let the cashier send it again.
- **SALE-11** When a sale is recorded, the screen clears the order and shows the change.
- **SALE-12** If a sale is rejected, the screen shows the reason and keeps the order, so the cashier can correct it.
- **SALE-13** If there is no answer, the screen shows the sale as "not confirmed", with "Retry" and "Void". Retry sends the same sale with the same key. Void sends the key: if the sale was recorded, it is voided with an automatic reason. If not, the key is marked as cancelled, and a late request with that key is rejected.
- **SALE-14** Voiding by key is safe to repeat and gives the same result. If there is no answer, the screen only offers to retry the void.
- **SALE-15** The screen tells the cashier to give change or return cash only after the server confirms.
- **SALE-16** The screen saves the unconfirmed sale or void in the browser before sending it, linked to the shift, and removes it when the server answers. It is still there after a reload.
- **SALE-17** While a sale or void is not confirmed, the screen does not allow another sale or closing the shift.

If a sale request has several problems, only the first one in this order is reported:

1. No valid session
2. Invalid request
3. Shift not found
4. Key already used: return the existing sale, or an error if the data differs or the key was cancelled
5. Shift closed
6. Unknown ticket
7. Not enough cash

### Tickets

- **TICKET-1** Each sale produces one PDF, with one page per passenger ticket. A sale of 3 tickets has 3 ticket pages.
- **TICKET-2** Each ticket has its own unique ID and shows the sale ID, route, price and validity date.
- **TICKET-3** The last page is the receipt: sale ID, tickets sold, exact total, rounded total, cash received and change.
- **TICKET-4** If printing fails, the sale stays valid. The PDF can be generated again from the list of sales and is marked "COPY". The ticket IDs do not change.
- **TICKET-5** A voided sale cannot be printed.

### Voiding and refunds

- **VOID-1** Only sales of the cashier's own open shift can be voided.
- **VOID-2** A sale is voided as a whole. To change a ticket, void the sale and sell again.
- **VOID-3** The customer gets the rounded total back in cash.
- **VOID-4** A sale is never deleted. The void records the date, time, reason and cashier.
- **VOID-5** A sale cannot be voided twice. This is reported even if the shift is already closed.
- **VOID-6** The screen reminds the cashier to take back all the printed tickets of the sale.

### Closing a shift

- **CLOSE-1** The cashier declares the counted cash before seeing the expected cash. While the shift is open, the API does not return the expected cash.
- **CLOSE-2** Expected cash = opening float + rounded totals of the sales that are not voided.
- **CLOSE-3** Difference = counted cash - expected cash. A negative result means cash is missing.
- **CLOSE-4** After closing, the cashier sees the balance: opening float and its difference, sales, voids, expected cash, counted cash and difference.
- **CLOSE-5** A closed shift never changes: no sales, no voids, no reopening.
- **CLOSE-6** If a sale and the close happen at the same time, either the sale is included in the expected cash or it is rejected.
- **CLOSE-7** Retrying the close is safe. The same counted cash returns the same balance. A different one is an error and changes nothing. The balance can also be read from the shift.
- **CLOSE-8** The session ends when the cashier leaves the balance screen with "Finish".
- **CLOSE-9** If closing gets no answer, the screen says that it does not know whether the shift was closed, keeps the count without letting the cashier edit it, and offers "Retry". If the shift was already closed with a different count, the screen says so and shows the stored balance.
- **CLOSE-10** Just before sending the close, the browser stores the shift ID and the cashier ID, never the count or the balance. When that cashier comes back after a reload, an open shift is counted again, and a closed one shows its balance. The ID is deleted with "Finish" or when another shift is opened.

If a shift request has several problems, only the first one in this order is reported:

1. No valid session
2. Invalid request
3. Opening: the session belongs to another cashier. Otherwise: shift not found
4. Opening: there is already an open shift. Closing: the shift is already closed with a different count

## 6. Theft and mistakes

The system cannot prevent theft. It leaves a trail that makes it visible.

| Situation | What makes it visible |
|---|---|
| Cash is taken from the opening float | Difference between assigned and opening float (OPEN-5) |
| The final count is adjusted to match | Blind count and a definitive close (CLOSE-1, CLOSE-5) |
| A sale is voided to keep the money | Date, time, reason and cashier of each void (VOID-4) |
| A sale is not recorded | The customer does not get a ticket (TICKET-1) |

**Known limits**
- A cashier can work out the expected cash by adding up the sales on the screen.
- Showing the assigned float makes it possible to confirm it without counting.
- Voids do not need approval until the manager role exists.
