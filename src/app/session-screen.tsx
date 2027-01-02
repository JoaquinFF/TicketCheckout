"use client";

import { useEffect, useState } from "react";
import { CashierView } from "./cashier-view";
import { LoginForm } from "./login-form";
import { errorMessage, t } from "./messages";
import { stateAfterRecheck, stateFrom, type State } from "./screen-state";
import { getSession } from "./session-client";

export function SessionScreen() {
  const [state, setState] = useState<State>({ view: "loading" });

  useEffect(() => {
    getSession().then((result) => setState(stateFrom(result)));
  }, []);

  // Every tab shares the cookie, so another cashier may have logged in elsewhere.
  useEffect(() => {
    if (state.view !== "cashier") return;
    async function recheck() {
      const result = await getSession();
      setState((current) => stateAfterRecheck(current, state, result));
    }
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [state]);

  async function retry() {
    setState({ view: "loading" });
    setState(stateFrom(await getSession()));
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-slate-100 p-4 text-slate-900">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center text-sm font-semibold tracking-wide text-slate-600">
          {t.appName}
        </p>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {state.view === "loading" && (
            <p role="status" className="text-center text-slate-600">
              {t.loading}
            </p>
          )}
          {state.view === "error" && (
            <>
              <p role="alert">{errorMessage(state.failure)}</p>
              <button
                type="button"
                onClick={retry}
                className="mt-6 h-12 w-full rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              >
                {t.tryAgain}
              </button>
            </>
          )}
          {state.view === "login" && (
            <LoginForm onLoggedIn={(session) => setState({ view: "cashier", session })} />
          )}
          {state.view === "cashier" && (
            <CashierView
              key={state.session.cashierId}
              session={state.session}
              onLoggedOut={() => setState({ view: "login" })}
            />
          )}
        </div>
      </div>
    </main>
  );
}
