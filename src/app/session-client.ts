const TIMEOUT_MS = 10_000;

export type Session = { cashierId: string; name: string; expiresAt: string };

// "code" comes from the API, except the two that describe a missing or
// unreadable answer: NO_CONNECTION and UNEXPECTED_ANSWER.
export type Failure = { ok: false; code: string; retryAfterSeconds: number | null };
export type Result<T> = { ok: true; value: T } | Failure;

export function getSession(): Promise<Result<Session>> {
  return send({ method: "GET", cache: "no-store" }, readSession);
}

export function logIn(cashierId: string, password: string): Promise<Result<Session>> {
  return send(
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cashierId, password }),
    },
    readSession,
  );
}

export async function logOut(): Promise<Result<null>> {
  const result = await send({ method: "DELETE" }, async () => null);
  // The session had already ended, which is what the cashier wanted.
  if (!result.ok && result.code === "UNAUTHENTICATED") return { ok: true, value: null };
  return result;
}

// The header can also hold a date, but the contract only allows seconds.
export function parseRetryAfter(header: string | null): number | null {
  return header !== null && /^[1-9]\d*$/.test(header) ? Number(header) : null;
}

async function send<T>(
  options: RequestInit,
  readValue: (response: Response) => Promise<T>,
): Promise<Result<T>> {
  let response: Response;
  try {
    response = await fetch("/api/session", {
      ...options,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, code: "NO_CONNECTION", retryAfterSeconds: null };
  }
  try {
    if (response.ok) return { ok: true, value: await readValue(response) };
    return {
      ok: false,
      code: await readErrorCode(response),
      retryAfterSeconds: parseRetryAfter(response.headers.get("Retry-After")),
    };
  } catch {
    return { ok: false, code: "UNEXPECTED_ANSWER", retryAfterSeconds: null };
  }
}

async function readSession(response: Response): Promise<Session> {
  const body = await response.json();
  const { cashierId, name, expiresAt } = body ?? {};
  if (![cashierId, name, expiresAt].every((value) => typeof value === "string")) {
    throw new Error("The answer is not a session.");
  }
  return { cashierId, name, expiresAt };
}

async function readErrorCode(response: Response): Promise<string> {
  const code = (await response.json())?.error?.code;
  if (typeof code !== "string") throw new Error("The answer has no error code.");
  return code;
}
