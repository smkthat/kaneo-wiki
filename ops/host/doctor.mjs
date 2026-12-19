import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { readFileSync } from "node:fs";

const { engines, packageManager } = JSON.parse(readFileSync("package.json", "utf8"));
function report(name, ok) {
  console.log(`${ok ? "OK" : "Missing or incompatible"}: ${name}`);
  if (!ok) process.exitCode = 1;
}

const [major, minor] = process.versions.node.split(".").map(Number);
const [minMajor, minMinor] = engines.node.replace(/^>=/, "").split(".").map(Number);
report(
  `Node ${engines.node} (found ${process.versions.node})`,
  major > minMajor || (major === minMajor && minor >= minMinor),
);
const pnpm = spawnSync("pnpm", ["--version"], { encoding: "utf8" });
report(packageManager, pnpm.status === 0 && pnpm.stdout.trim() === packageManager.split("@")[1]);
for (const command of [
  "git --version",
  "npm --version",
  "curl --version",
  "openssl version",
  "shasum --version",
  "tar --version",
  "docker compose version",
  "bash ops/host/check-engine.sh",
  "bash ops/host/check-image.sh",
]) {
  const [bin, ...args] = command.split(" ");
  report(command, spawnSync(bin, args, { stdio: "ignore", timeout: 10000 }).status === 0);
}
for (const port of [43881, 43883, 42881, 42883]) {
  const free = await new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
  console.log(`127.0.0.1:${port} ${free ? "free" : "unavailable or already running"}`);
}
