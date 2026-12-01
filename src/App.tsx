import { useEffect, useState } from "react";
import { Outlet, ScrollRestoration, useNavigation, useRouteError } from "react-router";
import { useRevealFallback } from "./lib/reveal";
import { refreshRooms } from "./lib/rooms";
import { useAccount } from './lib/account';
import { closeAccountRooms, roomsArePending } from './lib/account-rooms';

export function PageOpenError() {
  const error = useRouteError();
  useEffect(() => {
    window.dispatchEvent(new Event('story-page-error'));
    // A preview tab can keep an old importer after a hot update removes an export.
    if (!import.meta.hot || !(error instanceof SyntaxError) || !error.message.includes('does not provide an export named')) return;
    const key = `under-the-umbrella.preview-retry:${window.location.pathname}`;
    try {
      const now = Date.now();
      if (now - Number(sessionStorage.getItem(key) ?? 0) < 30_000) return;
      sessionStorage.setItem(key, String(now));
    } catch { return; } // Without a retry guard, leave the manual recovery buttons available.
    window.location.reload();
  }, [error]);
  return null;
}

export default function App() {
  // IntersectionObserver fallback for .reveal when the browser has no scroll-driven animations.
  useRevealFallback();
  const [visit, setVisit] = useState(0);
  const account = useAccount();
  useEffect(() => {
    if (account.phase === 'guest' || account.phase === 'error') closeAccountRooms();
  }, [account.phase]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (roomsArePending()) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const next = useNavigation().location;
  const address = next && `${next.pathname}${next.search}${next.hash}`;
  useEffect(() => {
    if (address) window.dispatchEvent(new CustomEvent('story-page-load', { detail: address }));
    else window.dispatchEvent(new Event('story-page-ready'));
  }, [address]);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) { refreshRooms(); setVisit(previous => previous + 1); }
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);
  return (
    <>
      <Outlet key={visit} />
      <ScrollRestoration />
    </>
  );
}
