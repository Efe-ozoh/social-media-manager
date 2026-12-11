"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** How long "Not now" hides the install card. */
const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;
const DISMISS_KEY = "codesync.pwa.install-dismissed";
const DISMISS_EVENT = "codesync:pwa-dismiss";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone;
  return (
    window.matchMedia("(display-mode: standalone)").matches || iosStandalone === true
  );
}

function subscribeToDisplayMode(onChange: () => void) {
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function subscribeToDismissal(onChange: () => void) {
  window.addEventListener(DISMISS_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(DISMISS_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function rememberDismissal() {
  try {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // Ignore a blocked storage API.
  }
  window.dispatchEvent(new Event(DISMISS_EVENT));
}

function recentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && Date.now() - at < DISMISS_MS;
  } catch {
    // A blocked storage API must not hide or duplicate the card forever.
    return false;
  }
}

/**
 * Install prompt and update prompt.
 *
 * Both are small bars at the bottom of the screen. The install bar appears
 * once, remembers "Not now" for two weeks, and hides itself when the app runs
 * standalone. The update bar waits for the user to press Update before the new
 * service worker takes over, so a reload never interrupts a draft by surprise.
 */
export function PwaExperience() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  // These two read the browser, so they are external stores: the server render
  // sees "not installed, not dismissed" and the client corrects it on hydrate.
  const standalone = useSyncExternalStore(subscribeToDisplayMode, isStandalone, () => false);
  const dismissed = useSyncExternalStore(
    subscribeToDismissal,
    recentlyDismissed,
    () => true,
  );
  const [showHelp, setShowHelp] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);
  const reloadRequestedRef = useRef(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      // Stop Chrome's own mini-infobar so the app can show its own card.
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    // The service worker caches build output by URL. In development those URLs
    // are not content-hashed, so caching them would serve stale chunks after
    // an edit. Only production registers.
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;

    const watch = (registration: ServiceWorkerRegistration) => {
      if (cancelled) return;
      if (registration.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(registration.waiting);
      }
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          // A new version is ready, but it stays waiting until the user says so.
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            setWaitingWorker(installing);
          }
        });
      });
    };

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        watch(registration);
        // Check for a new version when the tab comes back to the front.
        const onVisible = () => {
          if (document.visibilityState === "visible") {
            void registration.update().catch(() => {});
          }
        };
        document.addEventListener("visibilitychange", onVisible);
      } catch {
        // Registration can fail (private mode, unsupported browser). The app
        // works exactly as before without a service worker.
      }
    };

    // A controller change also happens on the very first install. Reload only
    // when the user pressed Update, so a first visit is never interrupted.
    const onControllerChange = () => {
      if (!reloadRequestedRef.current || reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void register();

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installEvent) {
      setShowHelp(true);
      return;
    }
    await installEvent.prompt();
    const choice = await installEvent.userChoice.catch(() => null);
    setInstallEvent(null);
    if (choice?.outcome !== "accepted") {
      rememberDismissal();
    }
  }, [installEvent]);

  const dismiss = useCallback(() => {
    rememberDismissal();
  }, []);

  const update = useCallback(() => {
    if (!waitingWorker) return;
    reloadRequestedRef.current = true;
    setWaitingWorker(null);
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  }, [waitingWorker]);

  const showInstall = !standalone && !dismissed;
  const showUpdate = waitingWorker !== null;

  if (!showInstall && !showUpdate && !showHelp) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4"
    >
      <div className="pointer-events-auto w-full max-w-md space-y-2">
        {showUpdate ? (
          <section
            aria-label="App update"
            className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">A new version is ready</p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Update when you are not in the middle of a post. The page
                reloads once.
              </p>
            </div>
            <button
              type="button"
              onClick={update}
              className="min-h-11 shrink-0 rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Update
            </button>
          </section>
        ) : null}

        {showInstall ? (
          <section
            aria-label="Install app"
            className="rounded-xl border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900"
              >
                CS
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Install CodeSync Hub</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Opens in its own window, with the same login.
                </p>
              </div>
            </div>

            {showHelp ? (
              <div className="mt-3 space-y-2 rounded-lg bg-zinc-50 p-3 text-xs text-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
                <p className="font-medium">Add it from the browser menu</p>
                <ul className="list-disc space-y-1 pl-4">
                  <li>iPhone or iPad (Safari): Share, then Add to Home Screen.</li>
                  <li>Android (Chrome): menu, then Install app.</li>
                  <li>Desktop Chrome or Edge: install icon in the address bar.</li>
                  <li>Firefox on desktop: this browser has no install prompt.</li>
                </ul>
              </div>
            ) : null}

            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismiss}
                className="min-h-11 rounded-lg px-3 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-11 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {installEvent ? "Install" : "How to install"}
              </button>
            </div>
          </section>
        ) : null}

        {showHelp && !showInstall ? (
          <section
            aria-label="Install instructions"
            className="rounded-xl border border-zinc-200 bg-white p-3 text-xs text-zinc-700 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
          >
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium text-sm text-zinc-900 dark:text-zinc-100">
                How to install
              </p>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                className="min-h-11 rounded-lg px-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>iPhone or iPad (Safari): Share, then Add to Home Screen.</li>
              <li>Android (Chrome): menu, then Install app.</li>
              <li>Desktop Chrome or Edge: install icon in the address bar.</li>
              <li>Firefox on desktop: this browser has no install prompt.</li>
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
