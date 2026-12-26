import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { candidate, loaderEnv, inventory, compare, connection, matchesHostVersion } from "./policy.mjs";

const plugin = "/opt/wiki/node_modules/kaneo-plugin-wiki";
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
  // Ports and other numbers in the message can coincide with SQLSTATE values.
  const code = detail.match(/\bcode:\s*['"]([A-Z0-9_]+)['"]/)?.[1] ?? error.code;
  if (error.signal || code === "ETIMEDOUT" || /\bETIMEDOUT\b/.test(detail)) return "migration (timeout)";
  if (code === "42501") return "migration (permission denied)";
  if (code === "57014") return "migration (query cancelled or timed out)";
  if (["28P01", "28000"].includes(code)) return "migration (authentication)";
  if (["55000", "57P03", "3D000"].includes(code) || /EAI_AGAIN|ENOTFOUND|ECONNREFUSED/.test(detail))
    return "migration (database unreachable)";
  if (code === "55P03") return "migration (lock timeout)";
  if (["42P01", "42703"].includes(code)) return "migration (maintenance required)";
  if (
    /Incomplete installation migrations|Installation migration checksum mismatch|Database requires a maintenance review|Applied migration|Reconcile project labels/.test(
      detail,
    )
  )
    return "migration (maintenance required)";
  if (/Unsafe installation role or schema|dedicated Wiki database/.test(detail))
    return "migration (wrong database, role or schema)";
  return "migration";
}

export function prepareStartup(env, version, { check, migrate }) {
  if (env.DISABLE_PLUGINS === "true") throw new Error("disabled");
  if (!matchesHostVersion(env.KANEO_VERSION)) throw new Error("KANEO_VERSION");
  stage("settings", () => connection(env));
  const before = stage("baseline", () => {
    const plugins = inventory(check(env.KANEO_CONFIG, loaderEnv(env, env.KANEO_CONFIG)));
    if (plugins.some(([id]) => id === "wiki")) throw new Error();
    return plugins;
  });
  stage("candidate", () => compare(before, inventory(check(candidate, loaderEnv(env, candidate))), version));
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
      check(config, env) {
        const result = JSON.parse(
          execFileSync("kaneo", ["plugin", "check", "--project", "/kaneo", "--config", config], { ...options, env }),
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
