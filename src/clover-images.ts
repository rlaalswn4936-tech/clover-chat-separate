// Public artwork shipped with the app. Only these internal paths can be saved in image fields.
export const cloverImages = [
  { path: '/images/winter-cover.webp', label: '겨울 표지', use: '표지', legacy: '/nuwKad7.jpeg', width: 832, height: 1216 },
  { path: '/images/jucheonmyeong-avatar.webp', label: '주천명 프로필', use: '캐릭터', legacy: '/d7R5ExD.jpeg', width: 581, height: 581 },
  { path: '/images/yun-yeomyeong-avatar.webp', label: '윤여명 프로필', use: '캐릭터', legacy: '/N21R4k7.jpeg', width: 1216, height: 832 },
  { path: '/images/rainy-street.webp', label: '비 오는 거리', use: '배너 · 포스트', legacy: '/y7t8XrP.png', width: 1216, height: 618 },
  { path: '/images/clover-rain-stage.svg', label: '비에 젖은 저녁 거리', use: '장면 배경', width: 1200, height: 720 },
  { path: '/images/noon-capsule-shop.webp', label: '한낮의 캡슐샵', use: '배너 · 포스트', legacy: '/x5FU6pf.jpeg', width: 1216, height: 486 },
  { path: '/jucheonmyeong-cover.webp', label: '바다 일러스트', use: '기본 그림', width: 832, height: 1216 },
  { path: '/jucheonmyeong-profile.webp', label: '주천명 기본 프로필', use: '기본 그림', width: 240, height: 240 },
] as const;

const paths = new Set<string>(cloverImages.map(image => image.path));
const aliases = new Map<string, string>(cloverImages.flatMap(image => 'legacy' in image ? [[image.legacy, image.path]] : []));

export function bundledImage(value: string): string {
  if (paths.has(value)) return value;
  try {
    const url = new URL(value);
    if ((url.origin === 'https://i.imgur.com' || url.origin === 'http://i.imgur.com') && !url.username && !url.password) return aliases.get(url.pathname) ?? '';
  } catch { /* Not a registered local path or Imgur address. */ }
  return '';
}

export const displayImage = (value: string) => bundledImage(value) || value;
