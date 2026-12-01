export const loadChatsPage = () => import('../pages/Chats');
export const loadRoomPage = () => import('../pages/ChatRoom');

export function preloadChatsPage() { void loadChatsPage().catch(() => {}); }
export function preloadRoomPage() { void loadRoomPage().catch(() => {}); }
