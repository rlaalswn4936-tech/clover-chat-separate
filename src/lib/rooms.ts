import { defaultCharacterId, defaultCharacterName, isCharacterId, opening, type StoryOpening, type StoryTurn } from '../story';
import { validCode } from './vault';
import type { RoomContext } from '../room-context';
import { currentAccountId } from './account';
import { currentRoomList, saveAccountRooms } from './account-rooms';

const key = 'under-the-umbrella.rooms.v1';
const oldThreadKey = 'under-the-umbrella.thread.v1';
const oldBackupKey = 'under-the-umbrella.vault.v1';
export const firstRoom = defaultCharacterId;
export const maxRoomTitle = 40;

export type Thread = { turns: StoryTurn[]; draft: string; opening?: StoryOpening; backupCode?: string; context?: RoomContext; characterId?: string; view?: 'messenger' | 'scene' };
export type Room = Thread & { id: string; number: number; copied?: true; branched?: true; title?: string };
export type RoomList = { next: number; rooms: Room[] };

let memory: RoomList | undefined;
export function refreshRooms() { memory = undefined; }
function persistLegacy(list: RoomList, keepInMemory = false) {
  if (keepInMemory) memory = list;
  try { sessionStorage.setItem(key, JSON.stringify(list)); memory = list; return true; }
  catch { return false; }
}

export function readLegacyRooms(): RoomList {
  if (memory) return memory;
  let thread: Thread = { turns: [], draft: '' };
  let backupCode: string | undefined;
  try {
    const list = JSON.parse(sessionStorage.getItem(key) ?? 'null') as RoomList | null;
    if (list && Array.isArray(list.rooms) && Number.isSafeInteger(list.next)) return (memory = list);
    const old = JSON.parse(sessionStorage.getItem(oldThreadKey) ?? 'null') as Thread | null;
    if (old && Array.isArray(old.turns) && typeof old.draft === 'string') thread = {
      turns: old.turns.map(turn => ({ ...turn, id: turn.id || crypto.randomUUID() })),
      draft: old.draft,
      opening: old.opening ?? (old.turns.length ? opening : undefined),
    };
  } catch { /* Local storage may be unavailable. */ }
  try {
    const code = localStorage.getItem(oldBackupKey) ?? '';
    if (validCode.test(code)) backupCode = code;
  } catch { /* Legacy recovery is optional. */ }
  const list: RoomList = { next: 2, rooms: [{ ...thread, backupCode, id: firstRoom, number: 1 }] };
  if (persistLegacy(list, true)) {
    try { sessionStorage.removeItem(oldThreadKey); } catch { /* Migration is already saved. */ }
  }
  return list;
}

export function loadRooms(): RoomList {
  return currentRoomList();
}

function persist(list: RoomList) { return Boolean(currentAccountId()) && saveAccountRooms(list); }

export const roomAddress = (id: string) => `/chats/${id}`;
export const folderAddress = (id: string) => `/chats?character=${encodeURIComponent(id)}`;
export const roomCharacter = (room: Thread) => isCharacterId(room.characterId) ? room.characterId : defaultCharacterId;
export const roomTitle = (room: Room, name = roomCharacter(room) === defaultCharacterId ? defaultCharacterName : '캐릭터') => room.title || (room.copied ? `${name} · 복사본 ${room.number}` : room.branched ? `${name} · 분기 ${room.number}` : room.number === 1 ? name : `${name} · 대화 ${room.number}`);

export function addRoom(source?: Room, initialOpening?: StoryOpening, characterId = defaultCharacterId) {
  const current = loadRooms();
  const room: Room = {
    id: crypto.randomUUID(), number: current.next, copied: source ? true : undefined,
    view: source?.view,
    turns: source?.turns ?? [], draft: '', opening: source?.opening ?? initialOpening, characterId: source ? roomCharacter(source) : characterId,
  };
  if (persist({ next: current.next + 1, rooms: [room, ...current.rooms] })) return room;
}

export function addBranch(source: Thread) {
  const current = loadRooms();
  const room: Room = { ...source, id: crypto.randomUUID(), number: current.next, branched: true };
  if (persist({ next: current.next + 1, rooms: [room, ...current.rooms] })) return room;
}

export function editRoom(id: string, change: (thread: Thread) => Thread, requireStorage = false) {
  const current = loadRooms();
  const old = current.rooms.find(room => room.id === id);
  if (!old) return;
  const thread = change(old);
  if (thread === old) return old;
  const room = { ...old, ...thread };
  const stored = persist({ ...current, rooms: current.rooms.map(item => item.id === id ? room : item) });
  if (stored || !requireStorage) return room;
}

export function removeRoom(id: string) {
  const current = loadRooms();
  const next = { ...current, rooms: current.rooms.filter(room => room.id !== id) };
  if (persist(next)) return next;
}

export function renameRoom(id: string, title: string) {
  const current = loadRooms();
  const name = title.trim();
  if (!name || name.length > maxRoomTitle || !current.rooms.some(room => room.id === id)) return;
  const next = { ...current, rooms: current.rooms.map(room => room.id === id ? { ...room, title: name } : room) };
  if (persist(next)) return next;
}
