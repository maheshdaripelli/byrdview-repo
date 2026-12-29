/* global process */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const tsc = resolve(root, "node_modules/typescript/bin/tsc");
if (!existsSync(resolve(root, "apps/api/tsconfig.json"))) {
  throw new Error(`Could not find the API project from ${root}`);
}

function run(command, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: "inherit" });
    child.on("exit", (code) => {
      if (code === 0) resolveRun();
      else reject(new Error(`${command} exited ${code}`));
    });
  });
}

await run(process.execPath, [tsc, "-b", "apps/api", "--pretty", "false"]);
if (!process.env.BYRDVIEW_ENV) process.env.BYRDVIEW_ENV = "local";
if (!process.env.BYRDVIEW_DATABASE_URL)
  process.env.BYRDVIEW_DATABASE_URL =
    "postgres://byrdview:byrdview@127.0.0.1:54329/byrdview";
if (!process.env.BYRDVIEW_REDIS_URL)
  process.env.BYRDVIEW_REDIS_URL = "redis://127.0.0.1:63799";
const server = spawn(
  process.execPath,
  ["apps/api/dist/owner-slice/server.js"],
  {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  },
);
server.on("exit", (code) => {
  process.exit(code ?? 0);
});
