import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { inventory, compare, connection } from "./policy.mjs";

const candidate = "/opt/wiki/kaneo.config.mjs";
const plugin = "/opt/wiki/node_modules/@local/kaneo-wiki";
function stage(name, fn) {
  try {
    return fn();
  } catch {
    throw new Error(name);
  }
}

export function migrationEnv(env) {
  const timeouts = "-c lock_timeout=3000 -c statement_timeout=25000";
  return {
    ...env,
    PGOPTIONS: env.PGOPTIONS ? env.PGOPTIONS + " " + timeouts : timeouts,
    PGCONNECT_TIMEOUT: "5",
  };
}

export function migrationIssue(error) {
  const detail = String(error.stderr ?? "");
  if (error.signal || error.code === "ETIMEDOUT") return "migration (timeout)";
  if (/28P01|28000/.test(detail)) return "migration (authentication)";
  if (/55000|EAI_AGAIN|ENOTFOUND|ECONNREFUSED|57P03|3D000/.test(detail)) return "migration (database unreachable)";
  if (/55P03/.test(detail)) return "migration (lock timeout)";
  if (/Database requires a maintenance review|Applied migration|Reconcile project labels/.test(detail))
    return "migration (maintenance required)";
  if (/Unsafe installation role or schema|dedicated Wiki database/.test(detail))
    return "migration (wrong database, role or schema)";
  return "migration";
}

export function prepareStartup(env, version, { check, migrate }) {
  if (env.DISABLE_PLUGINS === "true") throw new Error("disabled");
  stage("settings", () => connection(env));
  const before = stage("baseline", () => {
    const plugins = inventory(check(env.KANEO_CONFIG));
    if (plugins.some(([id]) => id === "wiki")) throw new Error();
    return plugins;
  });
  stage("candidate", () => compare(before, inventory(check(candidate)), version));
  try {
    migrate();
  } catch (error) {
    throw new Error(migrationIssue(error));
  }
}

if (import.meta.main) {
  const options = { stdio: "pipe", encoding: "utf8", timeout: 10000, killSignal: "SIGKILL" };
  try {
    const version = stage("package", () => JSON.parse(readFileSync(plugin + "/package.json", "utf8")).version);
    prepareStartup(process.env, version, {
      check(config) {
        const result = JSON.parse(
          execFileSync("kaneo", ["plugin", "check", "--project", "/kaneo", "--config", config], options),
        );
        if (result.configPath !== config) throw new Error();
        return result;
      },
      migrate() {
        execFileSync(process.execPath, [plugin + "/dist/migrate.mjs", "--install"], {
          ...options,
          timeout: 30000,
          env: migrationEnv(process.env),
        });
      },
    });
  } catch (error) {
    console.error("Wiki preparation failed at " + error.message + ".");
    process.exitCode = 1;
  }
}
