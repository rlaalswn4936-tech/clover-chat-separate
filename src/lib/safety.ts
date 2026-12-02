import { useCallback, useEffect, useRef, useState } from 'react';
import { accountHeaders } from './account';

export class SafetyError extends Error { constructor(message: string, readonly status = 0) { super(message); } }
const unavailable = '연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';

export async function safetyRequest<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET', payload?: unknown, extra?: Record<string, string>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/studio/safety/${path}`, {
      cache: 'no-store', method, signal: AbortSignal.timeout(20_000),
      headers: { ...accountHeaders(payload !== undefined), ...extra }, body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  } catch { throw new SafetyError('인터넷 연결을 확인해 주세요. 변경 내용은 이 화면에 그대로 남아 있어요.'); }
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || data === null) throw new SafetyError(data?.error ?? unavailable, response.status);
  return data;
}
export const safetyMessage = (error: unknown) => error instanceof SafetyError ? error.message : unavailable;

// 브라우저에 남기는 비상 사본: 네트워크가 끊겨도 입력이 사라지지 않게 한다.
const localKey = (key: string) => `clover.draft.${key}`;
export function readLocal<T>(key: string): T | undefined {
  try { const raw = localStorage.getItem(localKey(key)); return raw ? JSON.parse(raw) as T : undefined; } catch { return undefined; }
}
export const writeLocal = (key: string, value: unknown) => { try { localStorage.setItem(localKey(key), JSON.stringify(value)); } catch { /* 저장 공간이 없으면 화면에만 남는다. */ } };
export const clearLocal = (key: string) => { try { localStorage.removeItem(localKey(key)); } catch { /* ignore */ } };

export type AutosaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';
export const autosaveDelay = 2500;

// 입력이 멈춘 뒤 한 번만 임시저장한다. 실패하면 비상 사본을 남기고 다시 연결될 때 재시도한다.
export function useAutosave<T>(options: { id: string; value: T | undefined; active: boolean; save: (value: T) => Promise<unknown> }) {
  const { id, value, active, save } = options;
  const [state, setState] = useState<AutosaveState>('idle');
  const [message, setMessage] = useState('');
  const [savedAt, setSavedAt] = useState<Date>();
  const latest = useRef({ value, save, id });
  latest.current = { value, save, id };
  const running = useRef(false);

  const flush = useCallback(async () => {
    const { value: current, save: run, id: key } = latest.current;
    if (current === undefined || running.current) return;
    running.current = true; setState('saving'); setMessage('');
    try {
      await run(current);
      if (latest.current.value === current) { clearLocal(key); setState('saved'); setSavedAt(new Date()); }
      else setState('pending');
    } catch (error) { setState('error'); setMessage(safetyMessage(error)); }
    finally { running.current = false; }
  }, []);

  useEffect(() => {
    if (!active || value === undefined) return;
    writeLocal(id, value); setState('pending');
    const timer = window.setTimeout(() => void flush(), autosaveDelay);
    return () => window.clearTimeout(timer);
  }, [active, value, id, flush]);
  useEffect(() => {
    const online = () => { if (latest.current.value !== undefined && state === 'error') void flush(); };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [flush, state]);
  const reset = useCallback(() => { setState('idle'); setMessage(''); clearLocal(latest.current.id); }, []);
  return { state, message, savedAt, retry: flush, reset };
}
