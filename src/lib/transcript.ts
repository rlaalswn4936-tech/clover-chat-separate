import { revision, type RoomContext } from '../room-context';
import { emptyOpening, storyParts, type StoryOpening, type StoryReply, type StoryTurn } from '../story';

export const openingId = 'opening';
export type ChatMessage = { id: string } & ({ side: 'player'; value: string } | { side: 'character'; value: StoryReply });

export function effectiveOpening(opening: StoryOpening, context: RoomContext) {
  const change = context.edits?.[openingId]?.character;
  return change ? change.value ?? emptyOpening : opening;
}

export function effectiveTurns(turns: StoryTurn[], context: RoomContext): StoryTurn[] {
  if (!context.edits) return turns;
  return turns.map(turn => {
    const edit = context.edits?.[turn.id];
    return edit ? { ...turn, message: edit.player ? edit.player.value ?? '' : turn.message, reply: edit.character ? edit.character.value ?? emptyOpening : turn.reply } : turn;
  });
}

export function pendingContinuation(turns: StoryTurn[], context: RoomContext) {
  const last = turns.at(-1);
  return last && last.id === context.continuation?.value && last.message && !storyParts(last.reply).length ? last : undefined;
}

export function editMessage(context: RoomContext, message: ChatMessage, remove = false): RoomContext {
  const prior = context.edits?.[message.id];
  const change = message.side === 'player'
    ? { ...prior, player: revision(remove ? null : message.value, prior?.player) }
    : { ...prior, character: revision(remove ? null : message.value, prior?.character) };
  return { ...context, edits: { ...context.edits, [message.id]: change }, long: undefined };
}

export function branchTranscript(turns: StoryTurn[], opening: StoryOpening, context: RoomContext, message: ChatMessage) {
  const index = turns.findIndex(turn => turn.id === message.id);
  if (message.id !== openingId && index < 0) return;
  const prefix = turns.slice(0, index + 1).filter(turn => turn.message || storyParts(turn.reply).length);
  const copiedContext: RoomContext = { photo: context.photo, playerProfile: context.playerProfile, note: context.note, replyModel: context.replyModel };
  if (message.side === 'player' && index >= 0) {
    const last = prefix.at(-1)!;
    prefix[prefix.length - 1] = { ...last, reply: emptyOpening };
    copiedContext.continuation = revision(last.id);
  }
  return { turns: prefix, opening, context: copiedContext, draft: '' };
}
