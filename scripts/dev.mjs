// 미리보기: 화면(vite, 5173)을 바로 띄우고, 로컬 D1 준비 → wrangler dev(8787, /api)는 그 뒤에 병렬로.
// dist 가 없으면 wrangler 가 assets.directory 오류로 죽으므로 먼저 만든다.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });
const run = args => spawn(process.execPath, args, { stdio: "inherit" });
const web = run(["node_modules/vite/bin/vite.js", "--strictPort"]);
const init = run(["scripts/db-init.mjs"]);
let api, timer, stopping = false, restartDelay = 1000;

function startApi() {
  if (stopping) return;
  const child = run(["node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "0.0.0.0", "--port", "8787"]);
  api = child;
  let failures = 0;
  const probe = async () => {
    if (stopping || api !== child) return;
    try {
      const response = await fetch("http://127.0.0.1:8787/api/health", { signal: AbortSignal.timeout(2000) });
      if (!response.ok || !(await response.json()).ok) throw new Error("preview API unavailable");
      failures = 0;
      restartDelay = 1000;
    } catch {
      failures++;
    }
    if (stopping || api !== child) return;
    if (failures >= 3) {
      console.warn("[preview] API is not responding; restarting it without reloading the page.");
      child.kill("SIGTERM");
    } else {
      timer = setTimeout(probe, 5000);
    }
  };
  // Leave time for the first bundle; brief rebuilds should not interrupt the preview.
  timer = setTimeout(probe, 10_000);
  child.once("close", () => {
    api = undefined;
    clearTimeout(timer);
    if (stopping) return;
    timer = setTimeout(startApi, restartDelay);
    restartDelay = Math.min(restartDelay * 2, 30_000);
  });
}

init.on("exit", code => {
  if (code) console.error(`db-init exited ${code}; starting the API anyway`);
  startApi();
});
const stop = () => {
  stopping = true;
  clearTimeout(timer);
  for (const child of [web, init, api]) child?.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
