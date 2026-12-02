import { defaultDisplay, imageAddress } from './story';

export const postCategories = { notice: '공지사항', banner: '배너 포스트' } as const;
export type PostCategory = keyof typeof postCategories;
export const isPostCategory = (value: unknown): value is PostCategory => value === 'notice' || value === 'banner';
export const isEditorialId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
export const maxBanners = 12;
export const maxPosts = 200;
export const maxPostTitle = 80;
export const maxPostBody = 10000;

export type PostSummary = { id: string; category: PostCategory; title: string; updatedAt: string; cover?: string | null };
export type Post = PostSummary & { body: string };
export type Banner = { id: string; image: string; label: string; title: string; postId: string | null; characterId?: string | null; hidden?: boolean; link?: string | null };
export type BannerCollection = { items: Banner[]; revision: string | null };

export const bannerAddress = imageAddress;
export const defaultBanner = (display = defaultDisplay): Banner => ({ id: 'original', image: display.bannerImage, label: display.bannerLabel, title: display.bannerTitle, postId: null });
export const bulletinAddress = (category: PostCategory = 'notice') => `/notices${category === 'banner' ? '?category=banner' : ''}`;
export const postAddress = (id: string) => `/notices/${id}`;

export const isExternalLink = (value: string) => {
  try { const url = new URL(value); return url.protocol === 'https:' && Boolean(url.hostname.includes('.')); } catch { return false; }
};
