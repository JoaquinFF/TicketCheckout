import type { Failure } from "./session-client";

const en = {
  appName: "Ticket Checkout",
  loading: "Loading…",
  tryAgain: "Try again",
  logInTitle: "Log in",
  logInHint: "Enter your details to use the till.",
  cashierId: "Cashier ID",
  password: "Password",
  logIn: "Log in",
  loggingIn: "Logging in…",
  loggedInAs: "Logged in as",
  logOut: "Log out",
  loggingOut: "Logging out…",
  logOutFailed: "You may still be logged in.",
  blockedFor: "Time left:",
  unknownError: "Something went wrong. Try again.",
  errors: {
    INVALID_REQUEST: "Check the cashier ID and the password.",
    INVALID_CREDENTIALS: "Wrong cashier ID or password.",
    UNAUTHENTICATED: "Log in to continue.",
    TOO_MANY_ATTEMPTS: "Too many failed attempts. This cashier ID is blocked for a few minutes.",
    INTERNAL_ERROR: "The system had a problem. Try again.",
    NO_CONNECTION: "No answer from the system. Check the connection and try again.",
  },
};

// To add a language, add its texts here. TypeScript requires every key (D-44).
const texts = { en } satisfies Record<string, typeof en>;

export const t = texts.en;

export function errorMessage({ code }: Pick<Failure, "code">): string {
  const errors: Record<string, string> = t.errors;
  // hasOwn, so that a code like "constructor" does not find an inherited value.
  return (Object.hasOwn(errors, code) ? errors[code] : undefined) ?? t.unknownError;
}

export function formatTimeLeft(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
