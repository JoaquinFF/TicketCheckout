import type { NextRequest } from "next/server";

export const COOKIE = "session";

// Without a cookie it is an empty text, which matches no session.
export function readCode(request: NextRequest) {
  return request.cookies.get(COOKIE)?.value ?? "";
}
