import type { ReplyModel, StoryReply } from './story';

export const noteLimit = 1000;
export const playerProfileLimit = 1000;
export const memoryInterval = 5;
export const recentMemoryLimit = 10;
export const shortLimit = 300;
export const autoLongLimit = 1100;
export const manualLongLimit = 2300;

type Revision<T> = { stamp: string; value: T };
export type ShortMemory = { first: string; last: string; from: number; to: number; at: number; text: string; source?: string };
export type MessageEdit = { player?: Revision<string | null>; character?: Revision<StoryReply | null> };
export type MessageEdits = Record<string, MessageEdit>;
export type RoomContext = {
  photo?: Revision<string>;
  playerProfile?: Revision<string>;
  replyModel?: Revision<ReplyModel>;
  note?: Revision<string>;
  manual?: Revision<string>;
  long?: Revision<{ base: string; text: string; through: number; history?: string }>;
  short?: Record<string, Revision<ShortMemory>>;
  edits?: MessageEdits;
  continuation?: Revision<string>;
};

export const emptyContext: RoomContext = {};
export function revision<T>(value: T, previous?: { stamp: string }): Revision<T> {
  const before = Number(previous?.stamp.split(':', 1)[0]) || 0;
  return { stamp: `${String(Math.max(Date.now(), before + 1)).padStart(15, '0')}:${crypto.randomUUID()}`, value };
}

export function mergeContext(local: RoomContext, remote: RoomContext): RoomContext {
  const newer = <T>(a?: Revision<T>, b?: Revision<T>) => !a || (b && b.stamp > a.stamp) ? b : a;
  const photo = newer(local.photo, remote.photo), note = newer(local.note, remote.note);
  const playerProfile = newer(local.playerProfile, remote.playerProfile);
  const replyModel = newer(local.replyModel, remote.replyModel);
  const manual = newer(local.manual, remote.manual);
  const continuation = newer(local.continuation, remote.continuation);
  let edits = local.edits;
  for (const [id, item] of Object.entries(remote.edits ?? {})) {
    const current = edits?.[id];
    const player = newer(current?.player, item.player), character = newer(current?.character, item.character);
    if (player !== current?.player || character !== current?.character) {
      if (edits === local.edits) edits = { ...edits };
      edits![id] = { player, character };
    }
  }
  const base = manual?.stamp ?? '';
  const history = historyStamp(edits);
  const a = local.long?.value.base === base && (local.long.value.history ?? '') === history ? local.long : undefined;
  const b = remote.long?.value.base === base && (remote.long.value.history ?? '') === history ? remote.long : undefined;
  const long = a && b && a.value.through !== b.value.through ? (a.value.through > b.value.through ? a : b) : newer(a, b);
  let short = local.short;
  for (const [id, item] of Object.entries(remote.short ?? {})) {
    const current = short?.[id];
    if (!current || item.stamp > current.stamp) {
      if (short === local.short) short = { ...short };
      short![id] = item;
    }
  }
  if (photo === local.photo && playerProfile === local.playerProfile && replyModel === local.replyModel && note === local.note && manual === local.manual && long === local.long && short === local.short && edits === local.edits && continuation === local.continuation) return local;
  return { photo, playerProfile, replyModel, note, manual, long, short, edits, continuation };
}

const historyStamps = new WeakMap<MessageEdits, string>();
export function historyStamp(edits?: MessageEdits) {
  if (!edits) return '';
  const cached = historyStamps.get(edits);
  if (cached !== undefined) return cached;
  const stamp = Object.values(edits).flatMap(item => [item.player?.stamp, item.character?.stamp]).filter(Boolean).sort().join('|');
  historyStamps.set(edits, stamp);
  return stamp;
}

export function longRevision(context: RoomContext) {
  const value = context.long;
  return value && value.value.base === (context.manual?.stamp ?? '') && (value.value.history ?? '') === historyStamp(context.edits) ? value : undefined;
}

export function automaticLong(context: RoomContext) {
  return longRevision(context)?.value.text ?? '';
}

export function activeMemories(context: RoomContext, sources?: ReadonlyMap<string, string>) {
  return Object.values(context.short ?? {}).map(entry => entry.value).filter(entry => entry.text && (!sources || sources.get(entry.last) === (entry.source ?? '')))
    .sort((a, b) => b.to - a.to || b.at - a.at);
}

export function replyContext(context: RoomContext, sources?: ReadonlyMap<string, string>) {
  return { playerProfile: context.playerProfile?.value ?? '', note: context.note?.value ?? '', manual: context.manual?.value ?? '', long: automaticLong(context), short: activeMemories(context, sources).slice(0, recentMemoryLimit).reverse().map(entry => entry.text) };
}
