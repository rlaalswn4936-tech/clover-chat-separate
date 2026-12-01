import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import compression from "compression";

// 미리보기는 샌드박스 밖에서 열린다: 0.0.0.0 에 붙고 모든 호스트를 받는다.
// /api 는 같은 샌드박스의 wrangler dev(8787)로 넘긴다. 배포 뒤에는 같은 Worker 가 받는다.
const apiProxy = (proxyTimeout: number): ProxyOptions => ({
  target: "http://127.0.0.1:8787",
  proxyTimeout,
  configure(proxy) {
    proxy.on("error", (_error, _request, response) => {
      if (!("writeHead" in response) || response.headersSent || response.writableEnded || response.destroyed) return;
      response.writeHead(504, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "미리보기 연결이 지연되고 있어요. 잠시 뒤 다시 시도해 주세요.", connection: "unconfirmed" }));
    });
  },
});

export default defineConfig({
  plugins: [
    {
      name: "compress-preview-assets",
      configureServer(server) {
        const compress = compression();
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split("?", 1)[0];
          if (path === "/api" || path?.startsWith("/api/")) return next();
          compress(req, res, next);
        });
      },
    },
    react(),
    tailwindcss(),
  ],
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true, proxy: {
    "^/api/story/reply(?:\\?|$)": apiProxy(48_000),
    "^/api/studio/artwork/images(?:\\?|$)": apiProxy(46_000),
    "/api": apiProxy(12_000),
  } },
});
