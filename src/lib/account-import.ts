import { emptyContext, mergeContext } from '../room-context';
import { currentAccountId } from './account';
import { importAccountRoom, importedRoomIds, importedRoomState, openAccountRooms } from './account-rooms';
import { readLegacyRooms, type Room } from './rooms';
import { syncVault } from './vault';

const claimKey = 'clover-account-import.v1';
const sourceKey = 'clover-account-import-source.v1';
type Claim = { owner: string; done?: boolean };

function claim(): Claim | undefined {
  try { return JSON.parse(sessionStorage.getItem(claimKey) ?? 'null') ?? undefined; }
  catch { return undefined; }
}

export function legacyBatch(owner: string): Room[] {
  const claimed = claim();
  if (claimed && (claimed.owner !== owner || claimed.done)) return [];
  return readLegacyRooms().rooms.filter(room => room.id !== 'jucheonmyeong' || room.turns.length || room.draft || room.backupCode || room.title || room.context || room.opening);
}

async function derivedId(seed: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`clover-import-v1:${seed}`))).slice(0, 16);
  digest[6] = (digest[6] & 15) | 0x50;
  digest[8] = (digest[8] & 63) | 0x80;
  const hex = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function migrateLegacyRooms(owner: string, onProgress: (completed: number) => void, tabOnly = false) {
  const batch = legacyBatch(owner);
  if (currentAccountId() !== owner || !batch.length) return;
  const source = sessionStorage.getItem(sourceKey) ?? crypto.randomUUID();
  sessionStorage.setItem(sourceKey, source);
  // Bind before the first network write, so a partial run cannot be claimed by a second account.
  sessionStorage.setItem(claimKey, JSON.stringify({ owner }));
  const rooms = await Promise.all(batch.map(async room => ({ ...room, id: room.backupCode
    ? await derivedId(`vault:${room.backupCode}`)
    : uuid.test(room.id) ? room.id : await derivedId(`tab:${source}:${room.id}`) })));
  const existing = await importedRoomIds(owner, rooms.map(room => room.id));
  let completed = 0;
  let unfinished = 0;
  for (let start = 0; start < rooms.length; start += 3) {
    if (currentAccountId() !== owner) throw new Error('이전을 시작한 계정으로 다시 로그인해 주세요.');
    await Promise.all(rooms.slice(start, start + 3).map(async room => {
      try {
        if (!existing.has(room.id)) {
          let copy = room;
          if (!tabOnly && room.backupCode) {
            const backup = await syncVault(room.backupCode, undefined, [], undefined, emptyContext);
            const known = new Set(backup.turns.map(turn => turn.id));
            copy = { ...room, characterId: backup.characterId, opening: backup.opening, turns: [...backup.turns, ...room.turns.filter(turn => !known.has(turn.id))], context: mergeContext(room.context ?? emptyContext, backup.context?.value ?? emptyContext) };
          }
          await importAccountRoom(owner, copy);
        }
        onProgress(++completed);
      } catch { unfinished++; }
    }));
  }
  if (unfinished) throw new Error(`${unfinished}개 방을 옮기지 못했어요. 원본은 남아 있으니 같은 계정으로 다시 시도해 주세요.`);
  if (currentAccountId() !== owner) throw new Error('이전을 시작한 계정으로 다시 로그인해 주세요.');
  sessionStorage.setItem(claimKey, JSON.stringify({ owner, done: true }));
  await openAccountRooms(owner, true);
}

export async function restoreToAccount(owner: string, code: string, number: number) {
  const backup = await syncVault(code, undefined, [], undefined, emptyContext);
  let id = await derivedId(`vault:${code}`);
  let state = await importedRoomState(owner, id);
  // An explicit code restore may recreate a deleted room; a bulk retry never does.
  for (let attempt = 1; state === 'deleted'; attempt++) {
    id = await derivedId(`vault:${code}:restored:${attempt}`);
    state = await importedRoomState(owner, id);
  }
  if (state === 'saved') return { turns: backup.turns.length, existed: true };
  await importAccountRoom(owner, { id, number, draft: '', characterId: backup.characterId, opening: backup.opening, turns: backup.turns, context: backup.context?.value });
  await openAccountRooms(owner, true);
  return { turns: backup.turns.length, existed: false };
}
