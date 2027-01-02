import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { secondsUntil } from "@/server/login-attempts";
import { getSession, logIn, logOut, SESSION_SECONDS } from "@/server/session";
import { readJson } from "../read-json";
import { errorResponse, handle } from "../responses";

const COOKIE = "session";

// Same rules as LogInRequest in openapi.yaml.
const logInRequest = z.strictObject({
  cashierId: z.string().regex(/^[A-Za-z0-9_-]{1,50}$/),
  // The contract counts characters. "length" would count an emoji as two.
  password: z.string().min(1).refine((password) => [...password].length <= 200),
});

export const POST = handle(async (request) => {
  // An unreadable body is undefined, which the schema rejects.
  const body = logInRequest.safeParse(await readJson(request));
  if (!body.success) return errorResponse("INVALID_REQUEST");

  const result = await logIn(body.data.cashierId, body.data.password);
  if (result.status === "invalid-credentials") return errorResponse("INVALID_CREDENTIALS");
  if (result.status === "blocked") {
    const secondsLeft = secondsUntil(result.until, new Date());
    return errorResponse("TOO_MANY_ATTEMPTS", { "Retry-After": String(secondsLeft) });
  }

  const response = NextResponse.json(result.session, { status: 201 });
  setSessionCookie(request, response, result.code, SESSION_SECONDS);
  return response;
});

export const GET = handle(async (request) => {
  const session = await getSession(readCode(request));
  return session ? NextResponse.json(session) : errorResponse("UNAUTHENTICATED");
});

export const DELETE = handle(async (request) => {
  if (!(await logOut(readCode(request)))) return errorResponse("UNAUTHENTICATED");

  const response = new NextResponse(null, { status: 204 });
  setSessionCookie(request, response, "", 0);
  return response;
});

// Without a cookie it is an empty text, which matches no session.
function readCode(request: NextRequest) {
  return request.cookies.get(COOKIE)?.value ?? "";
}

function setSessionCookie(
  request: NextRequest,
  response: NextResponse,
  value: string,
  maxAge: number,
) {
  response.cookies.set(COOKIE, value, {
    path: "/",
    maxAge,
    httpOnly: true,
    sameSite: "strict",
    // Next.js also recognises HTTPS behind a proxy, from X-Forwarded-Proto.
    secure: request.nextUrl.protocol === "https:",
  });
}
