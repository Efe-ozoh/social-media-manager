import type { Metadata } from "next";
import { OfflineRetry } from "./offline-retry";

export const metadata: Metadata = {
  title: "Offline — CodeSync Hub",
  description: "CodeSync Hub needs a connection to show your account data.",
  robots: { index: false, follow: false },
};

/**
 * Offline fallback. Service workers only serve this page when the network is
 * gone, so it must stand alone: no session, no account data, no promises that
 * publishing or scheduling can happen offline.
 */
export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-2">
          <span
            aria-hidden
            className="inline-flex size-10 items-center justify-center rounded-xl bg-zinc-900 text-sm font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            CS
          </span>
          <h1 className="text-xl font-semibold tracking-tight">CodeSync Hub</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            You are offline. An internet connection is required to access your
            account data.
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
          <p>
            Posts, schedules and publishing all need the server. Nothing is
            saved, scheduled or published while you are offline.
          </p>
          <p className="mt-3">
            Check your connection, then try again. Your drafts are unchanged.
          </p>
        </div>

        <OfflineRetry />
      </div>
    </main>
  );
}
