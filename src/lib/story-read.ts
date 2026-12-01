const pending = new Map<string, Promise<unknown>>();
const temporaryStatuses = new Set([502, 503, 504]);

// Share requests across React's development remounts, but don't cache stale settings.
export function storyRead<T>(path: 'character' | 'characters' | `characters/${string}` | 'status', fresh = false): Promise<T> {
  const current = pending.get(path);
  if (current && !fresh) return current as Promise<T>;
  const request = read<T>(path).finally(() => { if (pending.get(path) === request) pending.delete(path); });
  pending.set(path, request);
  return request;
}

async function read<T>(path: string): Promise<T> {
  const signal = AbortSignal.timeout(15_000);
  for (let attempt = 0; attempt < 2; attempt++) {
    let response: Response | undefined;
    try {
      response = await fetch(`/api/story/${path}`, { signal, cache: 'no-store' });
    } catch (error) {
      if (attempt || signal.aborted || !(error instanceof TypeError)) throw error;
    }
    if (response?.ok) return await response.json() as T;
    if (response && (attempt || !temporaryStatuses.has(response.status))) throw new Error('Story check failed');
    await response?.body?.cancel();
    await new Promise(resolve => window.setTimeout(resolve, 300));
  }
  throw new Error('Story check failed');
}
