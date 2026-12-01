import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoryOpening } from '../story';
import { loadRooms, roomCharacter, type Room, type Thread } from './rooms';
import { BackupNotFound, newCode, syncVault, validCode, type Remote } from './vault';
import { emptyContext, mergeContext } from '../room-context';

const missingBackup = import.meta.env.DEV
  ? '미리보기에 이 코드의 백업이 없어요. 공개 앱에서 만든 코드는 같은 공개 주소에서 사용해 주세요. 미리보기에서 만든 코드라면 원래 방에서 동기화를 먼저 해 주세요.'
  : '이 공개 앱에 이 코드의 백업이 없어요. 코드를 만든 곳과 같은 앱 주소인지 확인해 주세요. 미리보기에서 만든 코드는 미리보기에서만 쓸 수 있어요.';

export function useBackup(thread: Room, opening: StoryOpening, setThread: (update: (prior: Thread) => Thread, requireStorage?: boolean) => boolean) {
  const code = thread.backupCode;
  const [status, setStatus] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [notice, setNotice] = useState('');
  const candidate = useRef('');
  const remote = useRef<Remote | undefined>(undefined);
  const inFlight = useRef(false);
  const current = useRef(thread);
  useEffect(() => { current.current = thread; }, [thread]);

  const refresh = useCallback(async () => {
    if (!code || inFlight.current) return;
    inFlight.current = true;
    setStatus('busy');
    setNotice('');
    try {
      const snapshot = current.current;
      const latest = await syncVault(code, remote.current, snapshot.turns, undefined, snapshot.context ?? emptyContext);
      remote.current = latest;
      setThread(prior => {
        const known = new Set(latest.turns.map(turn => turn.id));
        const merged = [...latest.turns, ...prior.turns.filter(turn => !known.has(turn.id))];
        const context = mergeContext(prior.context ?? emptyContext, latest.context?.value ?? emptyContext);
        if (roomCharacter(prior) === latest.characterId && context === (prior.context ?? emptyContext) && JSON.stringify(prior.opening) === JSON.stringify(latest.opening) && merged.length === prior.turns.length && merged.every((turn, i) => turn.id === prior.turns[i].id)) return prior;
        return { ...prior, characterId: latest.characterId, turns: merged, opening: latest.opening, context };
      });
      setStatus('done');
    } catch (error) {
      setStatus('error');
      setNotice(error instanceof BackupNotFound ? missingBackup : error instanceof Error && error.message.startsWith('기억 백업 용량') ? error.message : '대화와 설정 백업을 끝내지 못했어요. 이 탭의 내용은 남아 있어요. 다시 시도해 주세요.');
    } finally { inFlight.current = false; }
  }, [code, setThread]);

  useEffect(() => {
    if (code && !remote.current) void refresh();
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [code, refresh]);

  useEffect(() => {
    if (code && status === 'done') {
      const uploaded = new Set(remote.current?.turns.map(turn => turn.id));
      const saved = remote.current?.context?.value ?? emptyContext;
      if (thread.turns.some(turn => !uploaded.has(turn.id)) || mergeContext(saved, thread.context ?? emptyContext) !== saved) void refresh();
    }
  }, [code, refresh, status, thread.turns, thread.context]);

  async function pair(kind: 'create' | 'restore', input = '') {
    if (inFlight.current) return;
    if (!window.isSecureContext || !globalThis.crypto?.subtle) { setNotice('보안 주소에서 앱을 열고 다시 시도해 주세요.'); return; }
    const value = kind === 'create' ? (candidate.current ||= newCode()) : input.trim();
    if (!validCode.test(value)) { setStatus('error'); setNotice('복원 코드로 받은 43자를 그대로 붙여넣어 주세요.'); return; }
    if (kind === 'restore' && loadRooms().rooms.some(room => room.id !== thread.id && room.backupCode === value)) {
      setStatus('error'); setNotice('이 코드는 이미 이 탭의 다른 채팅방에 연결돼 있어요.'); return;
    }
    inFlight.current = true;
    setStatus('busy');
    setNotice('');
    try {
      const latest = await syncVault(value, undefined, kind === 'create' ? thread.turns : [], kind === 'create' ? { ...opening, characterId: roomCharacter(thread) } : undefined, kind === 'create' ? thread.context ?? emptyContext : emptyContext);
      const stored = setThread(prior => ({ ...prior, characterId: latest.characterId, turns: latest.turns, opening: latest.opening, backupCode: value, context: kind === 'restore' ? latest.context?.value : mergeContext(prior.context ?? emptyContext, latest.context?.value ?? emptyContext) }), true);
      if (!stored) {
        setStatus('error');
        setNotice('이 브라우저에 백업을 연결하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요. 현재 대화는 그대로예요.');
        return;
      }
      remote.current = latest;
      setStatus('done');
      candidate.current = '';
      return latest.turns.length;
    } catch (error) {
      setStatus('error');
      setNotice(error instanceof BackupNotFound ? missingBackup : error instanceof Error && error.message.startsWith('복원 코드') ? error.message : '저장 공간에 연결하지 못했어요. 현재 대화는 그대로예요. 다시 시도해 주세요.');
    } finally { inFlight.current = false; }
  }
  return { code, status, notice, pair, refresh, loaded: !code || Boolean(remote.current) };
}
