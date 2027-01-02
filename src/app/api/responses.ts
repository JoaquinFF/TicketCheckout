import { NextResponse, type NextRequest } from "next/server";

// The codes and their statuses come from openapi.yaml.
const ERRORS = {
  INVALID_REQUEST: { status: 400, message: "The request is not valid." },
  INVALID_CREDENTIALS: { status: 401, message: "Wrong cashier ID or password." },
  UNAUTHENTICATED: { status: 401, message: "Log in to continue." },
  TOO_MANY_ATTEMPTS: { status: 429, message: "Too many failed attempts. Try again later." },
  INTERNAL_ERROR: { status: 500, message: "Unexpected error." },
};

export function errorResponse(code: keyof typeof ERRORS, headers?: Record<string, string>) {
  const { status, message } = ERRORS[code];
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

// Wraps a route, so an unexpected error also has the shape of the contract.
export function handle(route: (request: NextRequest) => Promise<NextResponse>) {
  return async (request: NextRequest) => {
    try {
      return await route(request);
    } catch (error) {
      console.error(error);
      return errorResponse("INTERNAL_ERROR");
    }
  };
}
