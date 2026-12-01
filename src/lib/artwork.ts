import { accountHeaders } from './account';
import type { ArtworkUse } from '../artwork';

export class ArtworkError extends Error {
  constructor(message: string, readonly uses?: ArtworkUse[]) { super(message); }
}

export async function artworkRequest<T>(path = '', method = 'GET', data?: Blob | object, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(method === 'POST' ? 45000 : 12000);
  const binary = data instanceof Blob;
  const response = await fetch(`/api/studio/artwork${path}`, {
    method, cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { ...accountHeaders(Boolean(data) && !binary), ...(binary ? { 'Content-Type': data.type } : {}) },
    body: binary ? data : data ? JSON.stringify(data) : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new ArtworkError(body?.error || '이미지 관리에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', body?.uses);
  return body;
}
