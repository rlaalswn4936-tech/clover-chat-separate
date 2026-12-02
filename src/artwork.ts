export const artworkPrefix = '/api/artwork/';
export const artworkIdPattern = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const artworkId = new RegExp(`^${artworkIdPattern}$`);
export const isArtworkId = (value: unknown): value is string => typeof value === 'string' && artworkId.test(value);
export const artworkAddress = (id: string) => `${artworkPrefix}${id}`;
export const isArtworkAddress = (value: string) => value.startsWith(artworkPrefix) && isArtworkId(value.slice(artworkPrefix.length));
export const maxArtworkBytes = 5 * 1024 * 1024;
export const maxArtwork = 160;
export const maxArtworkFolders = 32;
export type ArtworkFolder = { id: string; label: string; parentId?: string | null };
export type ArtworkItem = { id: string; label: string; folderId: string | null; size?: number; createdAt?: string; useCount?: number };
export type ArtworkLibrary = { folders: ArtworkFolder[]; images: ArtworkItem[] };
export type ArtworkUse = { label: string; tab: 'cover' | 'character' | 'editorial' | 'assets' };

export const recommendedFolders = [
  { label: '홈페이지', children: ['표지', '배너', '배경'] },
  { label: '캐릭터', children: [] },
  { label: '채팅', children: ['기본 스탠딩', '상황별 스탠딩', '장면 배경'] },
  { label: '기타', children: [] },
] as const;

export function folderPath(folders: ArtworkFolder[], id: string | null | undefined) {
  const folder = folders.find(item => item.id === id);
  if (!folder) return '';
  const parent = folder.parentId ? folders.find(item => item.id === folder.parentId) : undefined;
  return parent ? `${parent.label} / ${folder.label}` : folder.label;
}

export function orderedFolders(folders: ArtworkFolder[]) {
  const top = folders.filter(item => !item.parentId || !folders.some(other => other.id === item.parentId));
  return top.flatMap(item => [{ folder: item, depth: 0 }, ...folders.filter(child => child.parentId === item.id).map(folder => ({ folder, depth: 1 }))]);
}

export const folderWithChildren = (folders: ArtworkFolder[], id: string) => [id, ...folders.filter(item => item.parentId === id).map(item => item.id)];
