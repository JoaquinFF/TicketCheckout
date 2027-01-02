import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import os from "node:os";
import { MongoClient } from "mongodb";

export const API_URL = process.env.API_URL ?? "http://localhost:3000/api";
// The app must use the same database.
export const MONGODB_URI =
  process.env.MONGODB_URI ?? "mongodb://localhost:27017/ticket-checkout-test?replicaSet=rs0";

type CashierDoc = { _id: string; name: string; passwordHash: string };
type SessionDoc = { _id: string; codeHash: string; expiresAt: Date };
type LoginAttemptsDoc = { _id: string; failures: number; expiresAt: Date };

// The driver loads "os" with a dynamic import, which Jest does not allow.
// "runtimeAdapters" is experimental, so a driver update may change it.
export const client = new MongoClient(MONGODB_URI, { runtimeAdapters: { os } });
export const db = client.db();

// Names and formats: D-41 in docs/decisions.md.
export const cashiers = db.collection<CashierDoc>("cashiers");
export const sessions = db.collection<SessionDoc>("sessions");
export const loginAttempts = db.collection<LoginAttemptsDoc>("loginAttempts");

// Calculated here on purpose, instead of reusing the code under test.
function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 5 });
  return `scrypt$16384$8$5$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function unknownCashierId() {
  return `test-${randomUUID()}`;
}

// Every test uses its own cashier, so a block in one does not affect another.
export async function createCashier() {
  const cashierId = unknownCashierId();
  const password = `right-${randomUUID()}`;
  await cashiers.insertOne({
    _id: cashierId,
    name: "Test Cashier",
    passwordHash: hashPassword(password),
  });
  return { cashierId, password };
}

type RequestOptions = {
  path?: string;
  cookie?: string;
  body?: unknown;
  headers?: Record<string, string>;
};

export async function request(method: string, options: RequestOptions = {}) {
  const { path = "/session", cookie, body } = options;
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: { ...headers, ...options.headers },
    // Text is sent as it is, to try invalid JSON or an exact size.
    body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
  });
  const isJson = response.headers.get("Content-Type")?.includes("application/json");
  return {
    status: response.status,
    headers: response.headers,
    body: isJson ? await response.json() : await response.text(),
  };
}

export function logIn(cashierId: string, password: string) {
  return request("POST", { body: { cashierId, password } });
}

// For tests that need a session to start with.
export async function openSession(cashierId: string, password: string) {
  const response = await logIn(cashierId, password);
  expect(response.status).toBe(201);
  const code = /^session=([^;]+)/.exec(response.headers.getSetCookie()[0] ?? "")?.[1];
  if (!code) throw new Error("The login did not return a session cookie.");
  return { code, cookie: `session=${code}`, expiresAt: response.body.expiresAt as string };
}

export async function failLogIn(cashierId: string, times: number) {
  for (let i = 0; i < times; i++) {
    expectError(await logIn(cashierId, "wrong"), 401, "INVALID_CREDENTIALS");
  }
}

export function expectError(
  { status, body }: { status: number; body: unknown },
  expectedStatus: number,
  code: string,
) {
  expect({ status, body }).toEqual({
    status: expectedStatus,
    body: { error: { code, message: expect.any(String) } },
  });
}

// Changes the stored date, so the tests do not wait for minutes or hours.
export async function expireSessionIn(cashierId: string, seconds: number) {
  const change = { $set: { expiresAt: new Date(Date.now() + seconds * 1000) } };
  expect((await sessions.updateOne({ _id: cashierId }, change)).matchedCount).toBe(1);
}

export async function expireAttemptsIn(cashierId: string, seconds: number) {
  const change = { $set: { expiresAt: new Date(Date.now() + seconds * 1000) } };
  expect((await loginAttempts.updateOne({ _id: cashierId }, change)).matchedCount).toBe(1);
}
