import { useEffect, useState } from 'react';
import { accountHeaders, useAccount } from './account';

export function useCreatorSession() {
  const account = useAccount();
  const identity = account.phase === 'member' ? account.user.id : account.phase;
  const [active, setActive] = useState('');
  useEffect(() => {
    if (identity === 'loading' || identity === 'error') return;
    let current: AbortController | undefined;
    function check() {
      current?.abort();
      const request = new AbortController();
      current = request;
      void fetch('/api/studio/session', { cache: 'no-store', headers: accountHeaders(), signal: AbortSignal.any([request.signal, AbortSignal.timeout(7000)]) })
        .then(response => response.ok ? response.json() : null)
        .then(data => { if (!request.signal.aborted) setActive(data?.active === true ? identity : ''); })
        .catch(() => { if (!request.signal.aborted) setActive(''); });
    }
    check();
    window.addEventListener('focus', check);
    return () => { current?.abort(); window.removeEventListener('focus', check); };
  }, [identity]);
  return active === identity;
}
