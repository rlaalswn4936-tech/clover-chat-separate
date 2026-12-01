import { useEffect, useState } from 'react';
import { defaultCharacter, defaultCharacterId, type CharacterCard, type PublicCharacter } from '../story';
import { storyRead } from './story-read';

const changeKey = 'under-the-umbrella.character-changed';

export function notifyCharacterSaved() {
  window.dispatchEvent(new Event(changeKey));
  try { localStorage.setItem(changeKey, crypto.randomUUID()); } catch { /* Other tabs refresh when opened. */ }
}

function useCharacterRead<T>(path: Parameters<typeof storyRead>[0], enabled = true) {
  const [result, setResult] = useState<{ path: string; data?: T; failed?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    let checking = 0, sequence = 0;
    async function refresh(fresh = false) {
      if (checking && !fresh) return;
      const id = ++sequence;
      checking = id;
      try {
        const data = await storyRead<T>(path, fresh);
        if (mounted && checking === id) setResult({ path, data });
      } catch {
        if (mounted && checking === id) setResult({ path, failed: true });
      }
      finally {
        if (checking === id) checking = 0;
      }
    }
    function onReturn() { if (document.visibilityState === 'visible') void refresh(); }
    function onSaved() { setResult(undefined); void refresh(true); }
    function onStorage(e: StorageEvent) { if (e.key === changeKey) onSaved(); }
    void refresh();
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('storage', onStorage);
    window.addEventListener(changeKey, onSaved);
    return () => {
      mounted = false;
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(changeKey, onSaved);
    };
  }, [path, enabled, attempt]);
  const current = enabled && result?.path === path ? result : undefined;
  return { data: current?.data, failed: Boolean(current?.failed), retry: () => { setResult(undefined); setAttempt(value => value + 1); } };
}

export function useCharacter(id = defaultCharacterId, enabled = true) {
  const { data, failed, retry } = useCharacterRead<PublicCharacter>(id === defaultCharacterId ? 'character' : `characters/${encodeURIComponent(id)}`, enabled);
  const character = data?.id && data.name ? data : data ? { ...data, id, name: defaultCharacter.name } : id === defaultCharacterId ? defaultCharacter : undefined;
  return { character, ready: Boolean(data), imagesReady: Boolean(data), failed, retry };
}

export function useCharacterCatalog(enabled = true) {
  return useCharacterRead<CharacterCard[]>('characters', enabled);
}
