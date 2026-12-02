import { bundledImage } from './clover-images';
import { isArtworkAddress } from './artwork';

export const opening = {
  scene: '젖은 번화가에 간판 불빛이 번져요. 주천명은 우산 손잡이를 고쳐 쥔 채 처마 끝에 서 있어요.',
  dialogue: '실례합니다. 괜찮으시다면, 우산을 같이 써도 될까요?',
};

export const replyModels = {
  'gemini-4-argon': 'Gemini 4 Argon',
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-opus-5': 'Claude Opus 5',
} as const;
export type ReplyModel = keyof typeof replyModels;
export const defaultReplyModel = 'gemini-4-argon' satisfies ReplyModel;
export const memoryReplyModel = 'claude-opus-5-5' satisfies ReplyModel;
// Keep the old export available to preview tabs still holding an older chat module.
export const modelName = replyModels[defaultReplyModel];
export function isReplyModel(value: unknown): value is ReplyModel {
  return typeof value === 'string' && Object.hasOwn(replyModels, value);
}
export const maxMessage = 1000;
export const maxTurns = 8;
export const maxStoryParts = 11;
export const maxNarration = 1600;
export const maxDialogue = 800;

export const defaultAvatar = '/images/jucheonmyeong-avatar.webp';
export const defaultArtwork = '/images/winter-cover.webp';
export const defaultDisplay = {
  coverImage: defaultArtwork, coverAlt: '겨울 표지 일러스트',
  bannerImage: defaultArtwork, bannerLabel: '첫 번째 이야기', bannerTitle: '비 오는 저녁',
};
export const maxAssets = 12;
export const defaultCharacterId = 'jucheonmyeong';
export const defaultCharacterName = '주천명';
export const maxCharacterName = 28;
export const maxExtraCharacters = 24;
export const isCharacterId = (value: unknown): value is string => typeof value === 'string' && (value === defaultCharacterId || /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value));
export type StoryPart = { kind: 'dialogue' | 'scene'; text: string };
export type StoryOpening = { scene: string; dialogue: string; parts?: StoryPart[] };
export type StoryImage = { url: string; alt: string };
export type StoryAsset = StoryImage & { id: string; trigger: string; use?: 'standing' };
export type StoryReply = StoryOpening & { image?: StoryImage; standing?: StoryImage };
export type SceneArtwork = { background?: StoryImage; standing?: StoryImage };
export const openingBackground: StoryImage = { url: '/images/clover-rain-stage.svg', alt: '비에 젖은 저녁 거리와 가게 불빛' };
export type StoryTurn = { id: string; message: string; reply: StoryReply };
export const emptyOpening: StoryOpening = { scene: '', dialogue: '' };

export function storyParts(reply: StoryOpening): StoryPart[] {
  return reply.parts ?? ([{ kind: 'dialogue', text: reply.dialogue }, { kind: 'scene', text: reply.scene }] as StoryPart[]).filter(part => part.text);
}
export type CharacterCard = { id: string; name: string; avatar: string; intro?: string };
export type PublicCharacter = CharacterCard & { opening: StoryOpening; display: typeof defaultDisplay; sceneArtwork?: SceneArtwork };
export type CharacterConfig = PublicCharacter & { prompt: string; assets: StoryAsset[] };
export const defaultCharacter: PublicCharacter = { id: defaultCharacterId, name: defaultCharacterName, opening, avatar: defaultAvatar, display: defaultDisplay };

export function imageAddress(value: string) {
  if (value.length > 1000) return '';
  if (isArtworkAddress(value)) return value;
  const local = bundledImage(value);
  if (local) return local;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return value;
  } catch { /* Not a URL. */ }
  return '';
}
