import type { RouteObject } from "react-router";
import App, { PageOpenError } from "./App";
import Home from "./pages/Home";
import { loadChatsPage, loadRoomPage } from "./lib/story-pages";
import AccountGate from './pages/AccountGate';

const chatRoom = () => loadRoomPage().then(({ default: Component }) => ({ Component }));

// Every page of the app is listed here, and only here. main.tsx builds the router from this
// array and exposes it as window.__baze.routes so the BAZE preview can list the pages.
// App (src/App.tsx) is the shell around every page; it renders the current page in <Outlet />.
// A page only the owner opens carries handle: { owner: true }: the preview's page list groups it
// apart from the visitor pages. The owner layer is in src/owner/ (src/owner/OWNER.md).
export const routes: RouteObject[] = [
  {
    element: <App />,
    errorElement: <PageOpenError />,
    hydrateFallbackElement: <></>,
    children: [
      { index: true, element: <Home /> },
      { path: "account", lazy: () => import('./pages/Account').then(({ default: Component }) => ({ Component })) },
      { element: <AccountGate />, children: [
        { path: "chats", lazy: () => loadChatsPage().then(({ default: Component }) => ({ Component })) },
        { path: "chats/jucheonmyeong", lazy: chatRoom },
        { path: "chats/:roomId", lazy: chatRoom },
      ] },
      { path: "notices", lazy: () => import("./pages/Notices").then(({ NoticeList: Component }) => ({ Component })) },
      { path: "notices/:postId", lazy: () => import("./pages/Notices").then(({ NoticePost: Component }) => ({ Component })) },
      { path: "studio", lazy: () => import("./pages/Studio").then(({ default: Component }) => ({ Component })), handle: { owner: true } },
      { path: "*", lazy: () => import("./pages/NotFound").then(({ default: Component }) => ({ Component })) },
    ],
  },
];
