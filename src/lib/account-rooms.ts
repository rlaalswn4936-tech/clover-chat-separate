import { useSyncExternalStore } from 'react';
import { accountData, accountScope, currentAccountId } from './account';
import type { Room, RoomList } from './rooms';

type Row = { id: string; payload: Room; version: number; deleted: boolean };
type Change = { room: Room | null };
type ErrorKind = 'network' | 'conflict';
type Store = {
  owner: string; list: RoomList; versions: Map<string, number>; pending: Map<string, Change>;
  loading?: Promise<void>; ready: boolean; working: boolean; timer?: number; error?: ErrorKind;
};
let store: Store | undefined;
let sequence = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => sequence;
const announce = () => { sequence++; for (const listener of listeners) listener(); };
const outboxKey = (owner: string) => `clover-${accountScope}-pending:${owner}`;
const empty: RoomList = { next: 1, rooms: [] };
const owns = (value: Store) => store === value && currentAccountId() === value.owner;
const comparable = (value: unknown): string => JSON.stringify(value, (_key, part: unknown) => {
  if (!part || typeof part !== 'object' || Array.isArray(part)) return part;
  return Object.fromEntries(Object.entries(part).sort(([a], [b]) => a.localeCompare(b)));
});

export function roomPayload(room: Room) {
  const { backupCode: _legacyCode, ...payload } = room;
  return payload;
}

function cacheOutbox(value: Store) {
  try {
    if (!value.pending.size) sessionStorage.removeItem(outboxKey(value.owner));
    else sessionStorage.setItem(outboxKey(value.owner), JSON.stringify([...value.pending].map(([id, change]) => [id, change, value.versions.get(id) ?? null])));
  } catch { /* A full tab still has the outbox in memory; see beforeunload guard. */ }
}

function makeStore(owner: string): Store {
  const next: Store = { owner, list: empty, versions: new Map(), pending: new Map(), ready: false, working: false };
  try {
    const records = JSON.parse(sessionStorage.getItem(outboxKey(owner)) ?? '[]') as [string, Change, number | null][];
    for (const [id, change, version] of records) {
      next.pending.set(id, change);
      if (version !== null) next.versions.set(id, version);
    }
  } catch { /* Account rows can still be opened without a local outbox. */ }
  return next;
}

async function listRows(owner: string) {
  const client = await accountData(owner);
  const rows: Row[] = [];
  let after: string | undefined;
  for (;;) {
    const query = client.from('clover_rooms').select('id,payload,version,deleted').eq('owner', owner).eq('scope', accountScope).order('id').limit(10).abortSignal(AbortSignal.timeout(20_000));
    const { data, error } = await (after ? query.gt('id', after) : query);
    if (error || currentAccountId() !== owner) throw new Error('서재를 불러오지 못했어요.');
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < 10) return rows;
    after = page.at(-1)?.id;
  }
}

function setRows(value: Store, rows: Row[]) {
  const rooms = new Map<string, Room>();
  const versions = new Map<string, number>();
  for (const row of rows) {
    if (!row.deleted) rooms.set(row.id, row.payload);
    versions.set(row.id, row.version);
  }
  for (const [id, change] of value.pending) {
    if (change.room) rooms.set(id, change.room); else rooms.delete(id);
    const previous = value.versions.get(id);
    if (previous === undefined) versions.delete(id); else versions.set(id, previous);
  }
  const ordered = [...rooms.values()].sort((a, b) => b.number - a.number || a.id.localeCompare(b.id));
  value.versions = versions;
  value.list = { next: Math.max(0, ...ordered.map(room => room.number)) + 1, rooms: ordered };
}

export async function openAccountRooms(owner: string, refresh = false) {
  if (currentAccountId() !== owner) return;
  if (store?.owner !== owner) { if (store) closeAccountRooms(); store = makeStore(owner); }
  const value = store;
  if (value.loading) return value.loading;
  if (value.ready && (!refresh || value.pending.size || value.working)) return;
  value.loading = (async () => {
    try {
      const rows = await listRows(owner);
      if (!owns(value)) return;
      setRows(value, rows);
      value.ready = true;
      value.error = undefined;
      if (value.pending.size) schedule(value, 0);
    } catch {
      if (owns(value)) value.error = 'network';
    } finally {
      value.loading = undefined;
      if (owns(value)) announce();
    }
  })();
  announce();
  return value.loading;
}

export function closeAccountRooms() {
  if (!store) return;
  window.clearTimeout(store.timer);
  store = undefined;
  announce();
}

export function currentRoomList() { return store && owns(store) ? store.list : empty; }
export function useAccountRoomList() { return useSyncExternalStore(subscribe, currentRoomList); }
export function roomsArePending() { return Boolean(store && owns(store) && store.pending.size); }

function schedule(value: Store, delay = 450) {
  window.clearTimeout(value.timer);
  value.timer = window.setTimeout(() => void writePending(value), delay);
}

export function saveAccountRooms(list: RoomList) {
  const value = store;
  if (!value || !owns(value) || !value.ready) return false;
  const before = new Map(value.list.rooms.map(room => [room.id, room]));
  for (const room of list.rooms) {
    if (before.get(room.id) !== room) value.pending.set(room.id, { room: roomPayload(room) });
    before.delete(room.id);
  }
  for (const [id] of before) {
    if (!value.versions.has(id) && !value.working && value.pending.has(id)) value.pending.delete(id);
    else value.pending.set(id, { room: null });
  }
  value.list = list;
  cacheOutbox(value);
  if (!value.error) schedule(value);
  announce();
  return true;
}

async function writePending(value: Store) {
  if (!owns(value) || !value.ready || value.working || value.error || !value.pending.size) return;
  value.working = true;
  try {
    const client = await accountData(value.owner);
    while (value.pending.size && owns(value)) {
      const [id, change] = value.pending.entries().next().value!;
      const version = value.versions.get(id);
      if (!change.room && version === undefined) {
        value.pending.delete(id);
        cacheOutbox(value);
        continue;
      }
      const query = version === undefined
        ? client.from('clover_rooms').insert({ scope: accountScope, owner: value.owner, id, payload: change.room })
        : client.from('clover_rooms').update(change.room ? { payload: change.room } : { deleted: true, payload: {} }).eq('owner', value.owner).eq('scope', accountScope).eq('id', id).eq('version', version);
      let { data, error } = await query.select('version').abortSignal(AbortSignal.timeout(16_000)).maybeSingle();
      if (!owns(value)) return;
      if (error?.code === '23505' || (!error && !data)) {
        // The previous write may have succeeded even though its response was lost.
        const remote = await client.from('clover_rooms').select('version,deleted,payload').eq('owner', value.owner).eq('scope', accountScope).eq('id', id).abortSignal(AbortSignal.timeout(16_000)).maybeSingle();
        if (!owns(value)) return;
        if (remote.error) throw new Error('account reconcile');
        const same = remote.data && (change.room ? !remote.data.deleted && comparable(remote.data.payload) === comparable(change.room) : remote.data.deleted);
        if (!same) { value.error = 'conflict'; return; }
        data = { version: remote.data!.version }; error = null;
      }
      if (error || !data) throw new Error('account save');
      value.versions.set(id, data.version as number);
      if (value.pending.get(id) === change) value.pending.delete(id);
      cacheOutbox(value);
    }
  } catch { if (owns(value)) value.error = 'network'; }
  finally { value.working = false; if (owns(value)) announce(); }
}

export async function retryRoomSync() {
  const value = store;
  if (!value || !owns(value) || value.error === 'conflict') return;
  if (!value.ready || !value.pending.size) return openAccountRooms(value.owner, true);
  value.error = undefined;
  announce();
  await writePending(value);
}

export async function saveConflictingCopies() {
  const value = store;
  if (!value || !owns(value) || value.error !== 'conflict' || value.working) return false;
  value.working = true;
  announce();
  try {
    const rows = await listRows(value.owner);
    if (!owns(value)) return false;
    const changes = [...value.pending.values()];
    value.pending.clear();
    setRows(value, rows);
    let number = value.list.next;
    const copies = changes.flatMap(({ room }) => room ? [{ ...room, id: crypto.randomUUID(), number: number++, copied: true as const }] : []);
    value.error = undefined;
    saveAccountRooms({ next: number, rooms: [...copies, ...value.list.rooms] });
    return true;
  } catch { return false; }
  finally { value.working = false; if (owns(value)) announce(); }
}

export function useRoomSync(owner?: string) {
  useSyncExternalStore(subscribe, snapshot);
  const value = store?.owner === owner && store && owns(store) ? store : undefined;
  return { ready: value?.ready ?? false, error: value?.error, pending: Boolean(value?.pending.size), working: Boolean(value?.working || value?.loading) };
}

export async function importedRoomIds(owner: string, ids: string[]) {
  const client = await accountData(owner);
  const result = new Set<string>();
  for (let i = 0; i < ids.length; i += 40) {
    const { data, error } = await client.from('clover_rooms').select('id').eq('owner', owner).eq('scope', accountScope).in('id', ids.slice(i, i + 40)).abortSignal(AbortSignal.timeout(16_000));
    if (error) throw new Error('이전한 방을 확인하지 못했어요.');
    for (const row of data ?? []) result.add(row.id as string);
  }
  return result;
}

export async function importAccountRoom(owner: string, room: Room) {
  const client = await accountData(owner);
  const { error } = await client.from('clover_rooms').upsert({ owner, scope: accountScope, id: room.id, payload: roomPayload(room) }, { onConflict: 'owner,scope,id', ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(20_000));
  if (error) throw new Error('채팅방을 옮기지 못했어요.');
}

export async function importedRoomState(owner: string, id: string) {
  const { data, error } = await (await accountData(owner)).from('clover_rooms').select('deleted').eq('owner', owner).eq('scope', accountScope).eq('id', id).abortSignal(AbortSignal.timeout(16_000)).maybeSingle();
  if (error) throw new Error('이전한 방을 확인하지 못했어요.');
  return data ? data.deleted ? 'deleted' : 'saved' : 'new';
}
