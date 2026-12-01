import { useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { retryAccount, useAccount } from '../lib/account';
import { openAccountRooms, retryRoomSync, saveConflictingCopies, useRoomSync } from '../lib/account-rooms';
import '../account.css';

export function RoomSyncNotice() {
  const account = useAccount();
  const sync = useRoomSync(account.phase === 'member' ? account.user.id : undefined);
  const navigate = useNavigate();
  if (sync.error === 'conflict') return <div className="account-sync account-sync-error" role="status">
    다른 기기에서 같은 방이 바뀌었어요. 덮어쓰지 않았어요. <button type="button" className="studio-secondary" disabled={sync.working} onClick={() => { void saveConflictingCopies().then(saved => { if (saved) void navigate('/chats'); }); }}>내 변경을 복사본으로 저장</button>
  </div>;
  if (sync.error) return <div className="account-sync account-sync-error" role="status">
    변경을 계정에 저장하지 못했어요. 이 탭을 닫기 전에 다시 시도해 주세요. <button type="button" className="studio-secondary" disabled={sync.working} onClick={() => { void retryRoomSync(); }}>다시 저장</button>
  </div>;
  return <p className="account-sync" role="status">{sync.pending ? '계정에 저장 중…' : '이 계정에 자동 저장돼요.'}</p>;
}

export default function AccountGate() {
  const account = useAccount();
  const owner = account.phase === 'member' ? account.user.id : undefined;
  const sync = useRoomSync(owner);
  const location = useLocation();
  useEffect(() => { if (owner) void openAccountRooms(owner); }, [owner]);
  useEffect(() => {
    if (!owner || location.pathname !== '/chats') return;
    const refresh = () => { if (document.visibilityState === 'visible') void openAccountRooms(owner, true); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [owner, location.pathname]);

  if (owner && sync.ready) return <Outlet key={owner} />;
  return <main className="story-shell inbox account-view">
    <header className="messenger-bar"><Link to="/" className="wordmark">Clover Chat</Link></header>
    <section className="inbox-content account-sheet">
      <h1>나의 채팅 서재</h1>
      {(account.phase === 'loading' || owner && !sync.error) && <p role="status">서재를 불러오는 중이에요.</p>}
      {account.phase === 'guest' && <><p>로그인하면 기존 방을 한꺼번에 가져오고 다른 기기에서도 대화를 이어갈 수 있어요.</p><Link className="studio-button" to="/account" state={{ from: location.pathname + location.search }}>로그인하고 서재 열기</Link></>}
      {account.phase === 'error' && <><p role="status">로그인 연결을 확인하지 못했어요.</p><button type="button" className="studio-secondary" onClick={retryAccount}>다시 불러오기</button></>}
      {owner && sync.error && <><p role="status">계정의 채팅방을 불러오지 못했어요.</p><button type="button" className="studio-secondary" onClick={() => { void openAccountRooms(owner, true); }}>다시 불러오기</button><Link to="/account">내 계정</Link></>}
    </section>
  </main>;
}
