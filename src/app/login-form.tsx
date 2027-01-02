import { useEffect, useState, type SubmitEvent } from "react";
import { errorMessage, formatTimeLeft, t } from "./messages";
import { secondsLeft } from "./screen-state";
import { logIn, type Failure, type Session } from "./session-client";

// With any other error, the same password may work on the next try.
const CLEARS_PASSWORD = ["INVALID_CREDENTIALS", "TOO_MANY_ATTEMPTS"];

const inputClass =
  "mt-1.5 h-12 w-full rounded-lg border border-slate-400 bg-white px-3 text-base outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/30 read-only:bg-slate-100 read-only:text-slate-500";

export function LoginForm({ onLoggedIn }: { onLoggedIn: (session: Session) => void }) {
  const [cashierId, setCashierId] = useState("");
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setSending(true);
    setFailure(null);
    const result = await logIn(cashierId, password);
    if (result.ok) return onLoggedIn(result.value);
    setSending(false);
    if (CLEARS_PASSWORD.includes(result.code)) setPassword("");
    setFailure(result);
  }

  // While sending, the fields are read-only so that an error always matches the
  // ID on the screen. "disabled" would also lose the focus.
  //
  // The button stays enabled during a block: it only affects one cashier ID,
  // and the server is what enforces it (AUTH-4).
  return (
    <form onSubmit={submit}>
      <h1 className="text-2xl font-semibold">{t.logInTitle}</h1>
      <p className="mt-1 text-sm text-slate-600">{t.logInHint}</p>

      <label className="mt-6 block text-sm font-medium">
        {t.cashierId}
        <input
          className={inputClass}
          name="cashierId"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          readOnly={sending}
          value={cashierId}
          onChange={(event) => {
            setCashierId(event.target.value);
            // The message was about the previous ID.
            setFailure(null);
          }}
        />
      </label>

      <label className="mt-4 block text-sm font-medium">
        {t.password}
        <input
          className={inputClass}
          name="password"
          type="password"
          autoComplete="current-password"
          readOnly={sending}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>

      {failure && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p role="alert">{errorMessage(failure)}</p>
          {failure.retryAfterSeconds !== null && (
            <TimeLeft seconds={failure.retryAfterSeconds} onEnd={() => setFailure(null)} />
          )}
        </div>
      )}

      <button
        type="submit"
        disabled={sending}
        className="mt-6 h-12 w-full rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60"
      >
        {sending ? t.loggingIn : t.logIn}
      </button>
    </form>
  );
}

function TimeLeft({ seconds, onEnd }: { seconds: number; onEnd: () => void }) {
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    // Compared with the clock, because browsers slow down timers in the background.
    const end = Date.now() + seconds * 1000;
    const timer = setInterval(() => {
      setLeft(secondsLeft(end, Date.now()));
    }, 250);
    return () => clearInterval(timer);
  }, [seconds]);

  useEffect(() => {
    if (left === 0) onEnd();
  }, [left, onEnd]);

  // Outside the alert, so a screen reader does not read it every second.
  return (
    <p className="mt-1">
      {t.blockedFor} <span className="font-semibold tabular-nums">{formatTimeLeft(left)}</span>
    </p>
  );
}
