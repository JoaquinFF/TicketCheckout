import { secondsLeft, stateAfterRecheck, stateFrom, type State } from "@/app/screen-state";
import type { Failure, Session } from "@/app/session-client";

const robin: Session = {
  cashierId: "cashier-1",
  name: "Robin Example",
  expiresAt: "2027-01-04T20:00:00.000Z",
};
const sam: Session = { ...robin, cashierId: "cashier-2", name: "Sam Example" };

function failure(code: string): Failure {
  return { ok: false, code, retryAfterSeconds: null };
}

describe("stateFrom", () => {
  test("a session shows the cashier", () => {
    expect(stateFrom({ ok: true, value: robin })).toEqual({ view: "cashier", session: robin });
  });

  test("no session shows the login", () => {
    expect(stateFrom(failure("UNAUTHENTICATED"))).toEqual({ view: "login" });
  });

  test.each(["INTERNAL_ERROR", "NO_CONNECTION", "SOMETHING_NEW"])(
    "%s shows the error, not the login",
    (code) => {
      expect(stateFrom(failure(code))).toEqual({ view: "error", failure: failure(code) });
    },
  );
});

describe("stateAfterRecheck", () => {
  const asked: State = { view: "cashier", session: robin };

  test("another cashier replaces the one on the screen", () => {
    expect(stateAfterRecheck(asked, asked, { ok: true, value: sam })).toEqual({
      view: "cashier",
      session: sam,
    });
  });

  test("the same cashier changes nothing", () => {
    expect(stateAfterRecheck(asked, asked, { ok: true, value: { ...robin } })).toBe(asked);
  });

  test("an ended session shows the login", () => {
    expect(stateAfterRecheck(asked, asked, failure("UNAUTHENTICATED"))).toEqual({ view: "login" });
  });

  test("any other error changes nothing", () => {
    expect(stateAfterRecheck(asked, asked, failure("NO_CONNECTION"))).toBe(asked);
  });

  test("an answer that arrives after logging out is ignored", () => {
    const current: State = { view: "login" };
    expect(stateAfterRecheck(current, asked, { ok: true, value: robin })).toBe(current);
  });

  test("an answer that arrives after another login is ignored", () => {
    const current: State = { view: "cashier", session: sam };
    expect(stateAfterRecheck(current, asked, failure("UNAUTHENTICATED"))).toBe(current);
  });
});

test.each([
  [5000, 0, 5],
  [5000, 4001, 1],
  [5000, 5000, 0],
  [5000, 9000, 0],
])("secondsLeft(%i, %i) is %i", (end, now, expected) => {
  expect(secondsLeft(end, now)).toBe(expected);
});
