import { blockEnd, secondsUntil } from "@/server/login-attempts";

const now = new Date("2027-01-04T08:00:00.000Z");
const inMilliseconds = (ms: number) => new Date(now.getTime() + ms);

test.each([
  ["no failures", null, false],
  ["4 failures", { failures: 4, expiresAt: inMilliseconds(1000) }, false],
  ["5 failures", { failures: 5, expiresAt: inMilliseconds(1) }, true],
  ["5 failures that expire now", { failures: 5, expiresAt: now }, false],
  ["5 expired failures", { failures: 5, expiresAt: inMilliseconds(-1) }, false],
])("AUTH-4: %s", (_name, attempts, isBlocked) => {
  const end = blockEnd(attempts && { _id: "cashier-1", ...attempts }, now);
  expect(end).toEqual(isBlocked ? attempts?.expiresAt : null);
});

test.each([
  ["rounds up", 1001, 2],
  ["is never less than 1", -500, 1],
  ["is never more than 300", 300_001, 300],
])("AUTH-4: the time left %s", (_name, milliseconds, seconds) => {
  expect(secondsUntil(inMilliseconds(milliseconds), now)).toBe(seconds);
});
