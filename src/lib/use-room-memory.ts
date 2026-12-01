import { useEffect, useMemo, useState } from 'react';
import { autoLongLimit, historyStamp, longRevision, memoryInterval, revision, shortLimit, type RoomContext } from '../room-context';
import type { StoryTurn } from '../story';
import { accountHeaders } from './account';

export type SaveContext = (change: (prior: RoomContext) => RoomContext) => boolean;

export function useRoomMemory(turns: StoryTurn[], context: RoomContext, unfinished: string | undefined, enabled: boolean, save: SaveContext) {
  const [failure, setFailure] = useState<{ history: string; message: string }>();
  const [working, setWorking] = useState(false);
  const [retry, setRetry] = useState(0);
  const history = historyStamp(context.edits);
  const error = failure?.history === history ? failure.message : '';
  const next = Math.floor((turns.length - (unfinished ? 1 : 0)) / memoryInterval);
  const sources = useMemo(() => {
    const sources = new Map<string, string>();
    for (let end = memoryInterval; end <= next * memoryInterval; end += memoryInterval) {
      const stamps = turns.slice(end - memoryInterval, end).flatMap(turn => {
        const edit = context.edits?.[turn.id];
        return [edit?.player?.stamp, edit?.character?.stamp].filter(Boolean);
      });
      sources.set(turns[end - 1].id, stamps.join('|'));
    }
    return sources;
  }, [next, turns, context.edits]);
  const long = longRevision(context);
  let end = 0;
  for (let i = 1; i <= next; i++) {
    const id = turns[i * memoryInterval - 1].id, entry = context.short?.[id];
    if (!entry || (entry.value.source ?? '') !== sources.get(id) || (history && (long?.value.through ?? 0) < i * memoryInterval)) { end = i * memoryInterval; break; }
  }
  const first = end ? turns[end - memoryInterval].id : '';
  const last = end ? turns[end - 1].id : '';
  const source = sources.get(last) ?? '';
  const previous = long?.value.text ?? '', base = context.manual?.stamp ?? '', manual = context.manual?.value ?? '';
  useEffect(() => {
    if (!enabled || !last || error) { setWorking(false); return; }
    const request = new AbortController();
    // Capture just this window; added turns shouldn't cancel an active summary.
    const batch = turns.slice(end - memoryInterval, end).map(({ message, reply }) => ({ message, reply: { scene: reply.scene, dialogue: reply.dialogue, parts: reply.parts } }));
    const setError = (message: string) => setFailure({ history, message });
    setWorking(true);
    const timer = window.setTimeout(async () => {
      try {
        const empty = batch.every(({ message, reply }) => !message && !reply.scene && !reply.dialogue && !reply.parts?.length);
        let result: { short?: string; long?: string } = { short: '', long: previous };
        if (!empty) {
          const res = await fetch('/api/story/memory', { method: 'POST', headers: accountHeaders(true),
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(43_000)]), body: JSON.stringify({ turns: batch, previous, manual }) });
          if (request.signal.aborted) return;
          if (res.status === 429) { setError('요약 요청이 많아요. 잠시 뒤 다시 시도해 주세요.'); return; }
          if (!res.ok) throw new Error();
          result = await res.json();
        }
        if (request.signal.aborted) return;
        const short = result.short?.trim() ?? '', longText = result.long?.trim() ?? '';
        if ((!empty && (!short || !longText)) || short.length > shortLimit || longText.length > autoLongLimit) throw new Error();
        if (!save(prior => {
          if (historyStamp(prior.edits) !== history || (prior.manual?.stamp ?? '') !== base) return prior;
          const entry = prior.short?.[last];
          const existingLong = longRevision(prior);
          return {
            ...prior,
            short: entry && (entry.value.source ?? '') === source ? prior.short : { ...prior.short, [last]: revision({ first, last, from: end - memoryInterval + 1, to: end, at: Date.now(), text: entry?.value.text === '' ? '' : short, source }, entry) },
            long: (existingLong?.value.through ?? 0) < end ? revision({ base, through: end, text: longText, history }, existingLong) : existingLong,
          };
        })) setError('기억을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
      } catch { if (!request.signal.aborted) setError('기억을 요약하지 못했어요. 다시 시도해 주세요.'); }
      finally { if (!request.signal.aborted) setWorking(false); }
    }, 350);
    return () => { window.clearTimeout(timer); request.abort(); };
  // The endpoint IDs identify the immutable window; only its prior summary is relevant.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, first, last, end, base, previous, history, source, save, error, retry]);

  return { sources, working, error, remaining: end ? next - end / memoryInterval + 1 : 0, retry: () => { setFailure(undefined); setRetry(value => value + 1); } };
}
