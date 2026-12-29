/**
 * Starts the finished build in Cloudflare's local runtime, asks it the live
 * check's questions, and stops it again. Nothing leaves this computer.
 *
 * Usage: node src/check/try.ts
 */
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(typeof address === "object" && address ? address.port : 8787));
    });
  });

const port = await freePort();
const site = `http://127.0.0.1:${port}`;
let log = "";
const wrangler = spawn(join("node_modules", ".bin", "wrangler"), ["dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--show-interactive-dev-session=false"], { env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" }, detached: true });
wrangler.stdout.on("data", (chunk) => (log += String(chunk)));
wrangler.stderr.on("data", (chunk) => (log += String(chunk)));
const stop = () => {
  // The runtime is a child of Wrangler, so stop the whole group.
  if (wrangler.pid && wrangler.exitCode === null) {
    try {
      process.kill(-wrangler.pid, "SIGTERM");
    } catch {
      // It has already stopped.
    }
  }
};
process.on("exit", stop);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(1));

let ready = false;
for (let i = 0; i < 90 && !ready && wrangler.exitCode === null; i += 1) {
  ready = await fetch(`${site}/health`).then((response) => response.ok, () => false);
  if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
}
if (ready) process.exitCode = spawnSync(process.execPath, [join("src", "check", "live.ts"), site], { stdio: "inherit" }).status ?? 1;
else {
  console.error(`The service did not start.\n${log.slice(-3000)}`);
  process.exitCode = 1;
}
stop();
