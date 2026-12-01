import { artworkIdPattern, artworkPrefix } from '../src/artwork';

export function imageReferences(...values: string[]) {
  const pattern = new RegExp(`${artworkPrefix}(${artworkIdPattern})(?![a-f0-9-])`, 'g');
  return JSON.stringify([...new Set(values.flatMap(value => [...value.matchAll(pattern)].map(match => match[1])))]);
}

// Used inside the same write statement: a stale draft cannot restore a deleted image address.
export const imagesPresent = `NOT EXISTS (SELECT 1 FROM json_each(?) AS ref WHERE NOT EXISTS (SELECT 1 FROM artwork_image WHERE id = ref.value))`;
export const missingArtwork = '삭제된 이미지가 연결돼 있어요. 해당 이미지를 빼거나 다른 이미지로 바꿔 주세요.';
