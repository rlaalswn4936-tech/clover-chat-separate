export const sectionIds = ['cover', 'banners', 'notices', 'characters'] as const;
export type SectionId = typeof sectionIds[number];
export const sectionLabels: Record<SectionId, string> = { cover: '표지', banners: '배너', notices: '공지사항', characters: '캐릭터 목록' };
export const fonts = { default: '기본', serif: '명조(글 느낌)', sans: '고딕(깔끔)' } as const;
export type FontId = keyof typeof fonts;
export const buttonStyles = { pill: '둥근 알약', rounded: '둥근 사각', square: '각진 사각' } as const;
export type ButtonStyle = keyof typeof buttonStyles;
export const borders = { none: '없음', thin: '얇게', bold: '굵게' } as const;
export type BorderId = keyof typeof borders;
export const maxText = { chapter: 24, title: 24, tagline: 100, section: 24 };

export type Block = { visible: boolean; title: string; count: number };
export type HomeLayout = {
  order: SectionId[];
  cover: { visible: boolean; nav: boolean; title: boolean; art: boolean; start: boolean };
  banners: Block; notices: Block; characters: Block;
  text: { chapter: string; title: string; tagline: string };
  theme: {
    background: string; accent: string; ink: string; headingFont: FontId; bodyFont: FontId;
    width: number; gap: number; radius: number; border: BorderId; button: ButtonStyle;
  };
};

export const defaultTheme: HomeLayout['theme'] = { background: '', accent: '', ink: '', headingFont: 'default', bodyFont: 'default', width: 1200, gap: 28, radius: 14, border: 'thin', button: 'pill' };
export const defaultLayout: HomeLayout = {
  order: ['cover', 'banners', 'notices', 'characters'],
  cover: { visible: true, nav: true, title: true, art: true, start: true },
  banners: { visible: false, title: '배너', count: 5 },
  notices: { visible: false, title: '공지사항', count: 3 },
  characters: { visible: false, title: '캐릭터', count: 8 },
  text: { chapter: '첫 번째 이야기', title: '우산 아래', tagline: '비가 내리던 저녁, 낯선 다정함을 만났어요.' },
  theme: defaultTheme,
};

export const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const flag = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
const str = (value: unknown, fallback: string, max: number, allowEmpty = false) => {
  if (typeof value !== 'string') return fallback;
  const next = value.replace(/[\r\n]+/g, ' ').trim();
  return next.length > max || (!next && !allowEmpty) ? fallback : next;
};
const num = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
const pick = <T extends string>(value: unknown, options: Record<T, string>, fallback: T): T => typeof value === 'string' && Object.hasOwn(options, value) ? value as T : fallback;
function block(value: unknown, base: Block): Block {
  const input = isObject(value) ? value : {};
  return { visible: flag(input.visible, base.visible), title: str(input.title, base.title, maxText.section, true), count: num(input.count, base.count, 1, 12) };
}

// Anything missing or invalid falls back to today's homepage, so a bad value never breaks the page.
export function sanitizeLayout(value: unknown): HomeLayout {
  const input = isObject(value) ? value : {};
  const given = Array.isArray(input.order) ? input.order.filter((item): item is SectionId => sectionIds.includes(item as SectionId)) : [];
  const order = [...new Set([...given, ...sectionIds])] as SectionId[];
  const cover = isObject(input.cover) ? input.cover : {};
  const text = isObject(input.text) ? input.text : {};
  const theme = isObject(input.theme) ? input.theme : {};
  const base = defaultLayout;
  return {
    order,
    cover: {
      visible: flag(cover.visible, true), nav: flag(cover.nav, true), title: flag(cover.title, true), art: flag(cover.art, true), start: flag(cover.start, true),
    },
    banners: block(input.banners, base.banners), notices: block(input.notices, base.notices), characters: block(input.characters, base.characters),
    text: {
      chapter: str(text.chapter, base.text.chapter, maxText.chapter, true), title: str(text.title, base.text.title, maxText.title),
      tagline: str(text.tagline, base.text.tagline, maxText.tagline, true),
    },
    theme: {
      background: isHex(theme.background) ? theme.background.toLowerCase() : '', accent: isHex(theme.accent) ? theme.accent.toLowerCase() : '', ink: isHex(theme.ink) ? theme.ink.toLowerCase() : '',
      headingFont: pick(theme.headingFont, fonts, 'default'), bodyFont: pick(theme.bodyFont, fonts, 'default'),
      width: num(theme.width, defaultTheme.width, 900, 1400), gap: num(theme.gap, defaultTheme.gap, 12, 64), radius: num(theme.radius, defaultTheme.radius, 0, 28),
      border: pick(theme.border, borders, 'thin'), button: pick(theme.button, buttonStyles, 'pill'),
    },
  };
}

export const presets: { id: string; label: string; hint: string; apply: (layout: HomeLayout) => HomeLayout }[] = [
  { id: 'classic', label: '기본형', hint: '지금 홈 모습 그대로 표지만 보여 줘요.', apply: l => ({ ...l, order: [...defaultLayout.order], cover: defaultLayout.cover, banners: { ...l.banners, visible: false }, notices: { ...l.notices, visible: false }, characters: { ...l.characters, visible: false } }) },
  { id: 'gallery', label: '갤러리형', hint: '표지 아래에 캐릭터와 배너를 크게 보여 줘요.', apply: l => ({ ...l, order: ['cover', 'characters', 'banners', 'notices'], cover: defaultLayout.cover, banners: { ...l.banners, visible: true }, notices: { ...l.notices, visible: false }, characters: { ...l.characters, visible: true, count: 12 } }) },
  { id: 'blog', label: '블로그형', hint: '표지 아래에 공지와 배너 중심으로 보여 줘요.', apply: l => ({ ...l, order: ['cover', 'notices', 'banners', 'characters'], cover: defaultLayout.cover, banners: { ...l.banners, visible: true }, notices: { ...l.notices, visible: true, count: 5 }, characters: { ...l.characters, visible: false } }) },
  { id: 'simple', label: '심플형', hint: '상단 메뉴를 줄이고 표지와 시작 버튼만 남겨요.', apply: l => ({ ...l, order: [...defaultLayout.order], cover: { ...defaultLayout.cover, nav: false }, banners: { ...l.banners, visible: false }, notices: { ...l.notices, visible: false }, characters: { ...l.characters, visible: false } }) },
];

export const themePresets: { id: string; label: string; theme: Pick<HomeLayout['theme'], 'background' | 'accent' | 'ink'> }[] = [
  { id: 'green', label: '기본 연녹색', theme: { background: '', accent: '', ink: '' } },
  { id: 'cream', label: '따뜻한 크림', theme: { background: '#fbf3e4', accent: '#8a4b2a', ink: '#4a2f22' } },
  { id: 'sky', label: '맑은 하늘', theme: { background: '#eaf3fb', accent: '#1f5f99', ink: '#1d3750' } },
  { id: 'night', label: '깊은 밤', theme: { background: '#14231b', accent: '#8fd4a8', ink: '#e8f1ea' } },
];

export function onColor(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#12251c' : '#ffffff';
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
// 공개 중인 홈과 임시저장본의 차이를 사람이 읽는 줄로 만든다.
export function describeLayoutDiff(published: HomeLayout, draft: HomeLayout): string[] {
  const lines: string[] = [];
  if (!sameValue(published.order, draft.order)) lines.push(`섹션 순서: ${published.order.map(id => sectionLabels[id]).join(' → ')}  ⇒  ${draft.order.map(id => sectionLabels[id]).join(' → ')}`);
  if (!sameValue(published.cover, draft.cover)) lines.push('표지 구성(메뉴·제목·그림·버튼 표시)');
  for (const id of ['banners', 'notices', 'characters'] as const) {
    const a = published[id], b = draft[id];
    if (a.visible !== b.visible) lines.push(`${sectionLabels[id]} 섹션: ${a.visible ? '표시' : '숨김'} → ${b.visible ? '표시' : '숨김'}`);
    if (a.title !== b.title) lines.push(`${sectionLabels[id]} 제목: '${a.title}' → '${b.title}'`);
    if (a.count !== b.count) lines.push(`${sectionLabels[id]} 표시 개수: ${a.count} → ${b.count}`);
  }
  const labels: Record<string, string> = { chapter: '표지 머리글', title: '홈 제목', tagline: '소개 문구' };
  for (const key of Object.keys(labels) as (keyof HomeLayout['text'])[]) if (published.text[key] !== draft.text[key]) lines.push(`${labels[key]}: '${published.text[key]}' → '${draft.text[key]}'`);
  const themeLabels: Record<string, string> = { background: '배경색', accent: '강조색', ink: '글자색', headingFont: '제목 글꼴', bodyFont: '본문 글꼴', width: '콘텐츠 너비', gap: '섹션 간격', radius: '모서리 둥글기', border: '테두리', button: '버튼 모양' };
  for (const key of Object.keys(themeLabels) as (keyof HomeLayout['theme'])[]) if (published.theme[key] !== draft.theme[key]) lines.push(`${themeLabels[key]}: ${published.theme[key] || '기본'} → ${draft.theme[key] || '기본'}`);
  return lines;
}
