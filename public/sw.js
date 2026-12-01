const offline = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clover Chat</title><body style="font:1rem/1.7 Pretendard,Apple SD Gothic Neo,Malgun Gothic,Noto Sans KR,system-ui,sans-serif;background:#f8f6ec;color:#184b38;padding:1.5rem;word-break:keep-all"><h1>인터넷에 연결해 주세요</h1><p>캐릭터와 대화하거나 기록을 불러오려면 연결이 필요해요.</p><a href="/" style="color:inherit">다시 열기</a></body></html>';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).catch(() => new Response(offline, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});
