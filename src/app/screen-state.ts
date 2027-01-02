import type { Failure, Result, Session } from "./session-client";

export type State =
  | { view: "loading" }
  | { view: "error"; failure: Failure }
  | { view: "login" }
  | { view: "cashier"; session: Session };

// Only UNAUTHENTICATED means there is no session. With any other error we do
// not know, so the login is not shown.
export function stateFrom(result: Result<Session>): State {
  if (result.ok) return { view: "cashier", session: result.value };
  if (result.code === "UNAUTHENTICATED") return { view: "login" };
  return { view: "error", failure: result };
}

// "asked" is the state when the session was asked for again. If the screen has
// changed since then, such as after logging out, the answer is out of date.
export function stateAfterRecheck(current: State, asked: State, result: Result<Session>): State {
  if (current !== asked || current.view !== "cashier") return current;
  if (result.ok && result.value.cashierId === current.session.cashierId) return current;
  const next = stateFrom(result);
  return next.view === "error" ? current : next;
}

export function secondsLeft(end: number, now: number): number {
  return Math.max(0, Math.ceil((end - now) / 1000));
}
