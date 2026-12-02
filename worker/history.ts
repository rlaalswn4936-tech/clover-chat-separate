// 변경 이력: 항목당 최근 20건만 남기고, 기록 실패가 저장 자체를 막지 않게 한다.
export const historyLimit = 20;

export async function recordHistory(db: D1Database, kind: string, target: string, label: string, summary: string, snapshot: unknown) {
  try {
    const now = new Date().toISOString();
    await db.batch([
      db.prepare('INSERT INTO studio_history (id, kind, target, label, summary, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), kind, target, label.slice(0, 120), summary.slice(0, 300), JSON.stringify(snapshot), now),
      db.prepare('DELETE FROM studio_history WHERE kind = ? AND target = ? AND id NOT IN (SELECT id FROM studio_history WHERE kind = ? AND target = ? ORDER BY created_at DESC, id LIMIT ?)').bind(kind, target, kind, target, historyLimit),
    ]);
  } catch { /* History is a convenience; the save itself already succeeded. */ }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const join = (parts: string[], empty: string) => parts.length ? parts.join(', ') : empty;

export function describeCharacterChange(before: Record<string, unknown>, after: Record<string, unknown>) {
  const labels: Record<string, string> = { name: '이름', opening: '첫 장면', prompt: '캐릭터 설정', avatar: '프로필 이미지', assets: '스탠딩 이미지', display: '표지·배너 설정', sceneArtwork: '장면 이미지' };
  return `바뀐 항목: ${join(Object.entries(labels).filter(([key]) => !same(before[key], after[key])).map(([, label]) => label), '변경 없음')}`;
}

export function describePostChange(before: { title: string; body: string }, after: { title: string; body: string }) {
  const parts: string[] = [];
  if (before.title !== after.title) parts.push(`제목 '${before.title.slice(0, 20)}' → '${after.title.slice(0, 20)}'`);
  if (before.body !== after.body) parts.push(`본문 ${before.body.length}자 → ${after.body.length}자`);
  return join(parts, '변경 없음');
}

type BannerLike = { id: string; title: string; image: string; postId: string | null; characterId?: string | null; hidden?: boolean; link?: string | null };
export function describeBannerChange(before: BannerLike[], after: BannerLike[]) {
  const parts: string[] = [];
  if (before.length !== after.length) parts.push(`배너 ${before.length}개 → ${after.length}개`);
  else if (!same(before.map(item => item.id), after.map(item => item.id))) parts.push('순서 변경');
  const changed = after.filter(item => { const old = before.find(other => other.id === item.id); return old && !same(old, item); }).map(item => item.title);
  if (changed.length) parts.push(`수정: ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ' 외' : ''}`);
  return join(parts, '변경 없음');
}
