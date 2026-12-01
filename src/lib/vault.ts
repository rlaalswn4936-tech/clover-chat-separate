import { defaultCharacterId, isCharacterId, type StoryOpening, type StoryTurn } from '../story';
import { emptyContext, mergeContext, type RoomContext } from '../room-context';

const encoder = new TextEncoder(), decoder = new TextDecoder();

function pack(buffer: Uint8Array) {
  let binary = '';
  for (let i = 0; i < buffer.length; i += 8192) binary += String.fromCharCode(...buffer.subarray(i, i + 8192));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const unpack = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export const newCode = () => pack(crypto.getRandomValues(new Uint8Array(32)));
export const validCode = /^[a-zA-Z0-9_-]{43}$/;
export class BackupNotFound extends Error {}

async function connect(code: string) {
  const raw = unpack(code);
  if (!validCode.test(code) || pack(raw) !== code) throw new Error('복원 코드를 다시 확인해 주세요.');
  const root = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const hkdf = (label: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('umbrella-backup-v1'), info: encoder.encode(label) });
  const [auth, key] = await Promise.all([
    crypto.subtle.deriveBits(hkdf('access'), root, 256),
    crypto.subtle.deriveKey(hkdf('encryption'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  ]);
  const token = Array.from(new Uint8Array(auth), b => b.toString(16).padStart(2, '0')).join('');

  async function request<T>(path: string, data?: unknown): Promise<T> {
    const res = await fetch(`/api/vault/${path}`, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, ...(data === undefined ? {} : { 'content-type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data), cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
    const body = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (res.status === 404 && path.startsWith('turns?') && body?.error) throw new BackupNotFound();
    if (!res.ok || !body) throw new Error(body?.error || '저장 공간에 연결하지 못했어요. 다시 시도해 주세요.');
    return body;
  }
  async function seal(data: unknown, label: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(label) }, key, encoder.encode(JSON.stringify(data)));
    const packed = new Uint8Array(iv.length + encrypted.byteLength);
    packed.set(iv); packed.set(new Uint8Array(encrypted), iv.length);
    return pack(packed);
  }
  async function unseal<T>(sealed: string, label: string) {
    const packed = unpack(sealed);
    return JSON.parse(decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: packed.slice(0, 12), additionalData: encoder.encode(label) }, key, packed.slice(12)))) as T;
  }
  return { request, seal, unseal };
}

type ContextBackup = { version: string | null; value: RoomContext };
export type Remote = { opening: StoryOpening; turns: StoryTurn[]; after: number; characterId: string; context?: ContextBackup };
type VaultOpening = StoryOpening & { characterId?: string };

async function syncContext({ request, seal, unseal }: Awaited<ReturnType<typeof connect>>, local: RoomContext, previous?: ContextBackup): Promise<ContextBackup> {
  const label = 'room-context-v1';
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await request<{ version: string | null; sealed?: string | null }>(previous?.version ? `context?known=${previous.version}` : 'context');
    const value = row.sealed ? await unseal<RoomContext>(row.sealed, label) : previous?.version === row.version ? previous.value : emptyContext;
    const merged = mergeContext(value, local);
    if (merged === value) return { version: row.version, value };
    const encrypted = await seal(merged, label);
    if (encrypted.length > 900_000) throw new Error('기억 백업 용량을 초과했어요. 이 기기에는 기존 내용이 남아 있어요.');
    const saved = await request<{ version?: string }>('context', { version: row.version, sealed: encrypted });
    if (saved.version) return { version: saved.version, value: merged };
    previous = undefined;
  }
  throw new Error('다른 기기에서 변경 중이에요. 다시 동기화해 주세요.');
}

export async function syncVault(code: string, prior: Remote | undefined, local: StoryTurn[], opening?: VaultOpening, context?: RoomContext): Promise<Remote> {
  const connection = await connect(code);
  const { request, seal, unseal } = connection;
  if (opening) await request('open', { opening: await seal(opening, 'opening') });
  const known = new Set(prior?.turns.map(turn => turn.id));
  const pending = local.filter(turn => !known.has(turn.id));
  for (let i = 0; i < pending.length; i += 12) {
    const turns = await Promise.all(pending.slice(i, i + 12).map(async turn => ({ turn: turn.id, sealed: await seal(turn, turn.id) })));
    await request('turns', { turns });
  }
  const turns = [...(prior?.turns ?? [])];
  let after = prior?.after ?? 0;
  let start = prior?.opening;
  let characterId = prior?.characterId ?? defaultCharacterId;
  let more: boolean;
  do {
    const page: { opening: string; turns: { seq: number; turn: string; sealed: string }[]; more: boolean } = await request(`turns?after=${after}`);
    if (!start) {
      const { characterId: savedId, ...scene } = await unseal<VaultOpening>(page.opening, 'opening');
      characterId = isCharacterId(savedId) ? savedId : defaultCharacterId;
      start = scene;
    }
    turns.push(...await Promise.all(page.turns.map(row => unseal<StoryTurn>(row.sealed, row.turn))));
    after = page.turns.at(-1)?.seq ?? after;
    more = page.more;
  } while (more);
  return { opening: start, characterId, turns, after, context: context && await syncContext(connection, context, prior?.context) };
}
