import { useCallback, useEffect, useState } from 'react';
import { Download, History, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import { safetyMessage, safetyRequest } from '../lib/safety';
import { notifyEditorialSaved } from '../lib/editorial';
import { notifyHomeSaved } from '../lib/home-layout';

type Entry = { id: string; kind: string; kindLabel: string; label: string; summary: string; createdAt: string; restorable: boolean };
type Row = { area: string; add: number; change: number; same: number; remain?: number; note?: string };
type Finding = { level: 'ok' | 'warn' | 'error'; area: string; subject: string; problem: string; fix: string };
type Message = { text: string; error?: true };
const levelText = { ok: '정상', warn: '확인 필요', error: '오류' } as const;
const when = (value: string) => new Date(value).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

function Notice({ message }: { message?: Message }) {
  return message ? <p className={`studio-toast${message.error ? ' studio-error' : ''}`} role={message.error ? 'alert' : 'status'}>{message.text}</p> : null;
}

function HistoryPanel({ onRestored }: { onRestored: () => void }) {
  const [items, setItems] = useState<Entry[]>();
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState('');
  const load = useCallback(() => { safetyRequest<Entry[]>('history').then(setItems).catch(error => setMessage({ text: safetyMessage(error), error: true })); }, []);
  useEffect(load, [load]);
  async function restore(item: Entry) {
    if (!window.confirm(`‘${item.label}’을(를) ${when(item.createdAt)} 이전 상태로 되돌릴까요?\n\n${item.summary}\n\n지금 상태도 이력에 남아 다시 되돌릴 수 있어요. 이미지 원본과 채팅 기록은 지워지지 않아요.`)) return;
    setBusy(item.id); setMessage(undefined);
    try { const result = await safetyRequest<{ message?: string }>(`history/${item.id}/restore`, 'POST'); setMessage({ text: result.message ?? '복원했어요.' }); notifyEditorialSaved(); notifyHomeSaved(); onRestored(); load(); }
    catch (error) { setMessage({ text: safetyMessage(error), error: true }); }
    finally { setBusy(''); }
  }
  return <section className="studio-panel studio-stack" aria-labelledby="history-title">
    <h2 id="history-title"><History size={19} aria-hidden="true" /> 변경 이력</h2>
    <p className="studio-editorial-help">홈 설정, 게시글, 배너, 캐릭터를 바꾸기 전 상태를 항목별로 최근 20건까지 보관해요. 이력을 복원해도 이미지 원본과 채팅 기록은 바뀌지 않아요. 표지 이미지와 이미지 보관함 자체는 이력에 포함하지 않아요.</p>
    <Notice message={message} />
    {!items ? <p role="status">이력을 불러오는 중…</p> : !items.length ? <p className="studio-empty">아직 기록된 변경이 없어요. 앞으로 저장하는 변경부터 기록돼요.</p> : <ul className="studio-post-list" aria-label="변경 이력">{items.map(item => <li key={item.id}>
      <div><strong>{item.label}</strong> <span className="studio-badge">{item.kindLabel}</span><br /><small>{when(item.createdAt)} · {item.summary}</small></div>
      {item.restorable ? <button type="button" className="studio-secondary" disabled={Boolean(busy)} onClick={() => void restore(item)}><RotateCcw size={15} aria-hidden="true" /> {busy === item.id ? '복원 중…' : '이 상태로 복원'}</button> : <small>내용 확인용 기록이에요.</small>}
    </li>)}</ul>}
  </section>;
}

function BackupPanel({ onRestored }: { onRestored: () => void }) {
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ name: string; data: unknown }>();
  const [rows, setRows] = useState<Row[]>();
  const [blocked, setBlocked] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  async function download() {
    setBusy(true); setMessage(undefined);
    try {
      const backup = await safetyRequest<{ createdAt: string }>('backup');
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `clover-backup-${backup.createdAt.slice(0, 10)}.json` });
      link.click(); URL.revokeObjectURL(url);
      setMessage({ text: '백업 파일을 내려받았어요. 이미지 파일은 들어 있지 않으니 이미지 보관함은 따로 보존해 주세요.' });
    } catch (error) { setMessage({ text: safetyMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  async function choose(selected?: File) {
    setRows(undefined); setConfirmed(false); setFile(undefined); setMessage(undefined);
    if (!selected) return;
    if (selected.size > 8 * 1024 * 1024) { setMessage({ text: '백업 파일이 너무 커요. 이 화면에서 내려받은 파일인지 확인해 주세요.', error: true }); return; }
    let data: unknown;
    try { data = JSON.parse(await selected.text()); } catch { setMessage({ text: '백업 파일을 읽을 수 없어요. JSON 형식의 백업 파일을 선택해 주세요.', error: true }); return; }
    setBusy(true);
    try { const result = await safetyRequest<{ rows: Row[]; blocked?: string | null }>('backup/preview', 'POST', data); setFile({ name: selected.name, data }); setRows(result.rows); setBlocked(result.blocked ?? null); }
    catch (error) { setMessage({ text: safetyMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  async function restore() {
    if (!file || !confirmed || !window.confirm('백업 내용으로 복원할까요? 같은 항목은 백업의 내용으로 덮어쓰고, 백업에 없는 항목은 그대로 둬요.')) return;
    setBusy(true); setMessage({ text: '복원하는 중이에요. 화면을 닫지 마세요…' });
    try {
      await safetyRequest('backup/restore', 'POST', { backup: file.data, confirm: true });
      setMessage({ text: '복원을 마쳤어요. 복원 직전 상태는 변경 이력에 자동으로 보관돼 있어요.' }); setFile(undefined); setRows(undefined); setConfirmed(false);
      notifyEditorialSaved(); notifyHomeSaved(); onRestored();
    } catch (error) { setMessage({ text: safetyMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  return <section className="studio-panel studio-stack" aria-labelledby="backup-title">
    <h2 id="backup-title"><Download size={19} aria-hidden="true" /> 백업과 복원</h2>
    <p className="studio-editorial-help">게시글, 캐릭터(첫 장면·설정), 배너, 홈 설정을 파일 하나로 저장해요. <strong>이미지 파일 자체는 들어 있지 않고 이미지 연결 주소만 담겨요.</strong> 이미지 보관함의 원본은 별도로 보존해 주세요. 채팅 기록은 백업에 포함하지 않아요.</p>
    <div className="studio-actions"><button type="button" className="studio-button" disabled={busy} onClick={() => void download()}><Download size={16} aria-hidden="true" /> 백업 파일 내려받기</button></div>
    <label className="studio-field">복원할 백업 파일<input type="file" name="backup-file" accept="application/json,.json" disabled={busy} onChange={e => { void choose(e.target.files?.[0]); e.target.value = ''; }} /></label>
    <Notice message={message} />
    {rows && file && <div className="studio-stack">
      <p><strong>{file.name}</strong> 검증을 마쳤어요. 복원하면 이렇게 바뀌어요.</p>
      <table className="studio-table"><thead><tr><th>항목</th><th>새로 추가</th><th>덮어씀</th><th>동일</th><th>복원 후에도 남음</th></tr></thead><tbody>{rows.map(row => <tr key={row.area}><td>{row.area}{row.note && <><br /><small>{row.note}</small></>}</td><td>{row.add}</td><td>{row.change}</td><td>{row.same}</td><td>{row.remain ?? 0}</td></tr>)}</tbody></table>
      {blocked && <p role="alert" className="studio-error">{blocked}</p>}
      <p><small>‘복원 후에도 남음’은 백업에 없어 지우지 않고 그대로 두는 항목이에요.</small></p>
      <label className="studio-field"><span><input type="checkbox" checked={confirmed} disabled={!!blocked} onChange={e => setConfirmed(e.target.checked)} /> 위 변경 내용을 확인했고, 복원 직전 상태가 자동 보관되는 것에 동의해요.</span></label>
      <div className="studio-actions"><button type="button" className="studio-remove" disabled={busy || !confirmed || !!blocked} onClick={() => void restore()}><Upload size={15} aria-hidden="true" /> {busy ? '복원 중…' : '복원하기'}</button></div>
    </div>}
  </section>;
}

function IntegrityPanel({ version }: { version: number }) {
  const [result, setResult] = useState<{ level: 'ok' | 'warn' | 'error'; checkedAt: string; findings: Finding[]; note: string }>();
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async () => {
    setBusy(true); setMessage(undefined);
    try { setResult(await safetyRequest('integrity')); } catch (error) { setMessage({ text: safetyMessage(error), error: true }); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { if (version > 0) void run(); }, [version, run]);
  return <section className="studio-panel studio-stack" aria-labelledby="integrity-title">
    <h2 id="integrity-title"><ShieldCheck size={19} aria-hidden="true" /> 데이터 점검</h2>
    <p className="studio-editorial-help">이미지·게시글·캐릭터·폴더 연결과 홈 설정을 살펴봐요. 점검은 아무것도 고치거나 지우지 않고, 문제와 해결 방법만 알려 줘요.</p>
    <div className="studio-actions"><button type="button" className="studio-button" disabled={busy} onClick={() => void run()}>{busy ? '점검 중…' : result ? '다시 점검' : '점검 시작'}</button></div>
    <Notice message={message} />
    {result && <>
      <p role="status"><strong>전체 결과: {levelText[result.level]}</strong> · {when(result.checkedAt)}</p>
      <ul className="studio-post-list" aria-label="점검 결과">{[...result.findings].sort((a, b) => ['error', 'warn', 'ok'].indexOf(a.level) - ['error', 'warn', 'ok'].indexOf(b.level)).map((item, i) => <li key={i}>
        <div><span className="studio-badge">{levelText[item.level]}</span> <strong>{item.area} · {item.subject}</strong><br /><small>{item.problem}{item.fix && ` → ${item.fix}`}</small></div>
      </li>)}</ul>
      <small>{result.note}</small>
    </>}
  </section>;
}

export function StudioSafety({ active, onRestored }: { active: boolean; onRestored: () => void }) {
  const [version, setVersion] = useState(0);
  useEffect(() => { if (active) setVersion(value => value || 1); }, [active]);
  return <div className="studio-stack"><HistoryPanel onRestored={() => { onRestored(); setVersion(v => v + 1); }} /><BackupPanel onRestored={() => { onRestored(); setVersion(v => v + 1); }} /><IntegrityPanel version={version} /></div>;
}
