import type { StoryPart as MessagePart } from '../story';

// Split lightweight narration markers without rendering user text as HTML or altering history.
export function messageParts(message: string): MessagePart[] {
  const parts: MessagePart[] = [];
  const word = /[\p{L}\p{N}]/u;
  let start = 0;
  let open: { index: number; marker: string } | undefined;
  const push = (kind: MessagePart['kind'], value: string) => {
    const text = value.trim();
    if (text) parts.push({ kind, text });
  };
  for (const { 0: marker, index } of message.matchAll(/(`+)[\s\S]*?\1|\\[\\*_]|\*+|_+/g)) {
    if (marker !== '*' && marker !== '_') continue;
    const before = message[index - 1] ?? '', after = message[index + 1] ?? '';
    if (marker === '_' && word.test(before) && word.test(after)) continue;
    if (open?.marker === marker && /\S/.test(before)) {
      push('dialogue', message.slice(start, open.index));
      push('scene', message.slice(open.index + 1, index));
      start = index + 1;
      open = undefined;
    } else if (/\S/.test(after) && (!open || open.marker === marker)) {
      open = { index, marker };
    }
  }
  push('dialogue', message.slice(start));
  return parts;
}
