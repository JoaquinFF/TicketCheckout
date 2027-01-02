import { scrypt } from "node:crypto";
import { getCollections } from "@/server/db";
import { hashPassword } from "@/server/password";
import { logIn } from "@/server/session";

// The real scrypt, but its calls are recorded.
jest.mock("node:crypto", () => {
  const crypto = jest.requireActual("node:crypto");
  return { ...crypto, scrypt: jest.fn(crypto.scrypt) };
});
jest.mock("@/server/db", () => ({ getCollections: jest.fn() }));

test("AUTH-16: an unknown ID costs the same password check as a wrong password", async () => {
  const cashier = { _id: "cashier-1", name: "Robin", passwordHash: await hashPassword("right") };
  const findCashier = async ({ _id }: { _id: string }) => (_id === cashier._id ? cashier : null);
  jest.mocked(getCollections).mockResolvedValue({
    cashiers: { findOne: findCashier },
    loginAttempts: { findOne: async () => null, findOneAndUpdate: async () => null },
  } as never);

  const wrongPassword = await logInAndRecord("cashier-1");
  const unknownId = await logInAndRecord("unknown");

  expect(wrongPassword.result).toEqual({ status: "invalid-credentials" });
  expect(wrongPassword.checks).toEqual([
    { password: "wrong", saltBytes: 16, hashBytes: 32, options: { N: 16384, r: 8, p: 5 } },
  ]);
  expect(unknownId).toEqual(wrongPassword);
});

async function logInAndRecord(cashierId: string) {
  jest.mocked(scrypt).mockClear();
  const result = await logIn(cashierId, "wrong");
  const checks = jest.mocked(scrypt).mock.calls.map(([password, salt, hashBytes, options]) => ({
    password,
    saltBytes: (salt as Buffer).length,
    hashBytes,
    options,
  }));
  return { result, checks };
}
