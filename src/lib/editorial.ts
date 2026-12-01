import { useEffect, useState } from 'react';
import { accountHeaders } from './account';

const signalName = 'clover.editorial-changed';
const unavailable = '연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
export class EditorialError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

export async function editorialRequest<T>(path: string, options?: { method: 'POST' | 'PUT'; data: unknown }, signal?: AbortSignal): Promise<T> {
  const base = options || path === 'collection' ? '/api/studio/editorial' : '/api/editorial';
  const deadline = AbortSignal.timeout(10_000);
  const response = await fetch(`${base}/${path === 'collection' ? 'banners' : path}`, {
    cache: 'no-store', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    method: options?.method,
    headers: base.startsWith('/api/studio') ? accountHeaders(Boolean(options)) : undefined,
    body: options ? JSON.stringify(options.data) : undefined,
  });
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || data === null) throw new EditorialError(data?.error ?? unavailable, response.status);
  return data;
}

export const editorialMessage = (error: unknown) => error instanceof EditorialError ? error.message : unavailable;

export function notifyEditorialSaved() {
  window.dispatchEvent(new Event(signalName));
  try { localStorage.setItem(signalName, crypto.randomUUID()); } catch { /* Refresh on focus instead. */ }
}

export function useEditorialRead<T>(path: string) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string; missing?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active: AbortController | undefined;
    const load = () => {
      if (active) return;
      const request = new AbortController();
      active = request;
      void editorialRequest<T>(path, undefined, request.signal).then(data => {
        if (!request.signal.aborted) setResult({ path, data });
      }).catch(error => {
        if (!request.signal.aborted) setResult(previous => previous?.path === path && previous.data && !(error instanceof EditorialError && error.status === 404) ? { ...previous, error: editorialMessage(error) } : { path, error: editorialMessage(error), missing: error instanceof EditorialError && error.status === 404 });
      }).finally(() => { if (active === request) active = undefined; });
    };
    function onSaved() { active?.abort(); active = undefined; load(); }
    function onStorage(event: StorageEvent) { if (event.key === signalName) onSaved(); }
    load();
    window.addEventListener('focus', load);
    window.addEventListener(signalName, onSaved);
    window.addEventListener('storage', onStorage);
    return () => {
      active?.abort();
      window.removeEventListener('focus', load);
      window.removeEventListener(signalName, onSaved);
      window.removeEventListener('storage', onStorage);
    };
  }, [path, attempt]);
  const current = result?.path === path ? result : undefined;
  return {
    ...current,
    replace: (data: T) => setResult({ path, data }),
    retry: () => { setResult(undefined); setAttempt(value => value + 1); },
  };
}
