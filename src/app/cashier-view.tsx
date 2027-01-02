import { useState } from "react";
import { errorMessage, t } from "./messages";
import { logOut, type Failure, type Session } from "./session-client";

type Props = { session: Session; onLoggedOut: () => void };

export function CashierView({ session, onLoggedOut }: Props) {
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function leave() {
    setSending(true);
    setFailure(null);
    const result = await logOut();
    if (result.ok) return onLoggedOut();
    setSending(false);
    setFailure(result);
  }

  return (
    <>
      <p className="text-sm text-slate-600">{t.loggedInAs}</p>
      <h1 className="mt-1 text-2xl font-semibold break-words">{session.name}</h1>

      {failure && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {errorMessage(failure)} {t.logOutFailed}
        </p>
      )}

      <button
        type="button"
        onClick={leave}
        disabled={sending}
        className="mt-6 h-12 w-full rounded-lg border border-slate-400 font-semibold hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60"
      >
        {sending ? t.loggingOut : t.logOut}
      </button>
    </>
  );
}
