import type { ArtworkUse } from '../artwork';

export function ArtworkUses({ uses, onLocate }: { uses: ArtworkUse[]; onLocate: (tab: ArtworkUse['tab']) => void }) {
  if (!uses.length) return <p>저장된 화면에 연결된 곳이 없어요.</p>;
  return <div className="studio-stack">
    <p>아래 항목을 눌러 설정 화면에서 다른 그림으로 바꾸거나 연결을 해제한 뒤 저장해 주세요.</p>
    <ul className="artwork-use-list">{uses.map(use => <li key={`${use.tab}:${use.label}`}>
      <button type="button" className="studio-secondary" onClick={() => onLocate(use.tab)}>{use.label} · 설정 화면 열기</button>
    </li>)}</ul>
  </div>;
}
