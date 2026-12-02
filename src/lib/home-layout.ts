import { useEffect, useState } from 'react';
import { defaultLayout, sanitizeLayout, type HomeLayout } from '../home-layout';

const signalName = 'under-the-umbrella.home-changed';
export function notifyHomeSaved() {
  window.dispatchEvent(new Event(signalName));
  try { localStorage.setItem(signalName, crypto.randomUUID()); } catch { /* Other tabs refresh when opened. */ }
}

export function useHomeLayout() {
  const [layout, setLayout] = useState<HomeLayout>(defaultLayout);
  useEffect(() => {
    let mounted = true;
    const load = () => {
      void fetch('/api/home', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()).then(data => { if (mounted) setLayout(sanitizeLayout(data)); }).catch(() => { /* Keep the current look. */ });
    };
    const onStorage = (e: StorageEvent) => { if (e.key === signalName) load(); };
    const onVisible = () => { if (!document.hidden) load(); };
    load();
    window.addEventListener(signalName, load);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => { mounted = false; window.removeEventListener(signalName, load); window.removeEventListener('storage', onStorage); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return layout;
}
