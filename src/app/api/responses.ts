import { NextResponse, type NextRequest } from "next/server";

// The codes and their statuses come from openapi.yaml.
const ERRORS = {
  INVALID_REQUEST: { status: 400, message: "The request is not valid." },
  INVALID_CREDENTIALS: { status: 401, message: "Wrong cashier ID or password." },
  UNAUTHENTICATED: { status: 401, message: "Log in to continue." },
  TOO_MANY_ATTEMPTS: { status: 429, message: "Too many failed attempts. Try again later." },
  SESSION_CHANGED: { status: 409, message: "The session belongs to another cashier." },
  SHIFT_ALREADY_OPEN: { status: 409, message: "This cashier already has an open shift." },
  SHIFT_NOT_FOUND: { status: 404, message: "Shift not found." },
  SHIFT_CLOSED: { status: 409, message: "The shift is closed." },
  INTERNAL_ERROR: { status: 500, message: "Unexpected error." },
};

export function errorResponse(code: keyof typeof ERRORS, headers?: Record<string, string>) {
  const { status, message } = ERRORS[code];
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

// Wraps a route, so an unexpected error also has the shape of the contract.
// The context holds the parameters of the path, such as the shift ID.
export function handle<Context>(
  route: (request: NextRequest, context: Context) => Promise<NextResponse>,
) {
  return async (request: NextRequest, context: Context) => {
    try {
      return await route(request, context);
    } catch (error) {
      console.error(error);
      return errorResponse("INTERNAL_ERROR");
    }
  };
}
