import { getCollections, type LoginAttemptsDoc } from "./db";

const MAX_FAILURES = 5;
const BLOCK_SECONDS = 5 * 60;

// Returns when the block ends, or null if the cashier ID is not blocked.
export async function findBlock(cashierId: string) {
  const { loginAttempts } = await getCollections();
  return blockEnd(await loginAttempts.findOne({ _id: cashierId }), new Date());
}

// Counts a failure, unless the ID is already blocked: then it changes nothing
// and returns when the block ends. A single operation, so failures that arrive
// together all count (AUTH-12) and a block is never extended (AUTH-4).
export async function recordFailure(cashierId: string) {
  const { loginAttempts } = await getCollections();
  const now = new Date();
  // A missing count compares as expired.
  const isActive = { $gt: ["$expiresAt", now] };
  const isBlocked = { $and: [isActive, { $gte: ["$failures", MAX_FAILURES] }] };

  const previous = await loginAttempts.findOneAndUpdate(
    { _id: cashierId },
    [
      {
        $set: {
          failures: {
            $cond: [isBlocked, "$failures", { $cond: [isActive, { $add: ["$failures", 1] }, 1] }],
          },
          expiresAt: {
            $cond: [isBlocked, "$expiresAt", new Date(now.getTime() + BLOCK_SECONDS * 1000)],
          },
        },
      },
    ],
    { upsert: true, returnDocument: "before" },
  );
  return blockEnd(previous, now);
}

// Resets the count, unless the ID is blocked: then it returns when the block ends.
export async function clearFailures(cashierId: string) {
  const { loginAttempts } = await getCollections();
  await loginAttempts.deleteOne({
    _id: cashierId,
    $or: [{ failures: { $lt: MAX_FAILURES } }, { expiresAt: { $lte: new Date() } }],
  });
  return findBlock(cashierId);
}

export function blockEnd(attempts: LoginAttemptsDoc | null, now: Date) {
  const isBlocked =
    attempts !== null && attempts.failures >= MAX_FAILURES && attempts.expiresAt > now;
  return isBlocked ? attempts.expiresAt : null;
}

// Whole seconds, within the limits of the contract.
export function secondsUntil(end: Date, now: Date) {
  const seconds = Math.ceil((end.getTime() - now.getTime()) / 1000);
  return Math.min(Math.max(seconds, 1), BLOCK_SECONDS);
}
