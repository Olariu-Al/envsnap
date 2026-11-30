#!/usr/bin/env node
// envsnap: version control for .env files, stored in a 1Claw vault. Shows key names, never values.
//   envsnap push [file]        store the file as a new version (skipped if unchanged)
//   envsnap log                versions, with keys added/removed (from metadata: nothing decrypted)
//   envsnap diff <a> [b]       added / removed / changed key names between two versions (b = latest)
//   envsnap rollback <v>       make version v the latest again (history is kept)
//   envsnap run [--version v] -- <cmd> [args]   run cmd with the bundle as env vars; nothing written to disk
import { createClient } from "@1claw/sdk";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

type Client = ReturnType<typeof createClient>;
type Envelope<T> = { data: T | null; error: { message: string; detail?: string } | null; meta?: { status: number } };
export type Ctx = { c: Client; vault: string; path: string; log: (s: string) => void };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECT = /^[A-Za-z0-9._-]{1,64}$/;
const MAX_BYTES = 256 * 1024;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Unwrap an SDK envelope. A 402 is quota or payment: stop, never retry. */
function must<T>(res: Envelope<T>, what: string): T {
  if (!res.error) return res.data as T;
  const status = res.meta?.status ?? 0;
  if (status === 402) throw new ApiError(402, `${what}: 402 quota or payment required. Stopping (not retrying). Check \`1claw billing usage\`.`);
  throw new ApiError(status, `${what}: HTTP ${status} ${res.error.detail ?? res.error.message}`);
}

// shortcut: one KEY=VALUE per line (no multi-line quoted values); upgrade if someone stores PEM blocks in .env.
export function parseEnv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) throw new Error(`line ${i + 1} is not KEY=VALUE`); // never echo the line: it may hold a value
    const quoted = /^(['"])(.*)\1$/.exec(m[2]);
    out.set(m[1], quoted ? quoted[2] : m[2].replace(/\s+#.*$/, ""));
  });
  return out;
}

/** Key names only: + added, - removed, ~ value changed. */
export function diffKeys(from: Map<string, string>, to: Map<string, string>): string[] {
  const lines: string[] = [];
  for (const k of [...new Set([...from.keys(), ...to.keys()])].sort()) {
    if (!from.has(k)) lines.push(`+ ${k}`);
    else if (!to.has(k)) lines.push(`- ${k}`);
    else if (from.get(k) !== to.get(k)) lines.push(`~ ${k}`);
  }
  return lines;
}

const latest = async ({ c, vault, path }: Ctx) => {
  const res = await c.secrets.get(vault, path);
  if (res.error && res.meta?.status === 404) return null;
  return must(res, `read ${path}`);
};

const version = async ({ c, vault, path }: Ctx, v: number) => must(await c.secrets.getVersion(vault, path, v), `read ${path} v${v}`);

const store = async ({ c, vault, path }: Ctx, text: string, extra: Record<string, unknown> = {}) =>
  must(
    await c.secrets.set(vault, path, text, { type: "env_bundle", metadata: { keys: [...parseEnv(text).keys()].sort(), ...extra } }),
    `write ${path}`,
  );

function versionArg(v: string | undefined): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`version must be a positive integer, got ${JSON.stringify(v ?? "")}`);
  return n;
}

export async function push(ctx: Ctx, file = ".env"): Promise<number> {
  if (!existsSync(file)) throw new Error(`${file} not found`);
  if (statSync(file).size > MAX_BYTES) throw new Error(`${file} is over ${MAX_BYTES / 1024} KB`);
  const text = readFileSync(file, "utf8");
  const next = parseEnv(text); // validate before anything is sent
  const prev = await latest(ctx);
  if (prev && prev.value === text) {
    ctx.log(`no changes: ${ctx.path} is still v${prev.version}`);
    return 0;
  }
  const saved = await store(ctx, text, { file: basename(file) });
  const changes = prev ? diffKeys(parseEnv(prev.value), next) : [...next.keys()].sort().map((k) => `+ ${k}`);
  ctx.log(`pushed ${ctx.path} v${saved.version} (${next.size} keys)`);
  for (const l of changes) ctx.log(`  ${l}`);
  return 0;
}

export async function history(ctx: Ctx): Promise<number> {
  const { versions } = must(await ctx.c.secrets.listVersions(ctx.vault, ctx.path), `versions of ${ctx.path}`);
  const sorted = [...versions].sort((a, b) => b.version - a.version);
  const keysOf = (m: Record<string, unknown> | undefined) => new Set(Array.isArray(m?.keys) ? (m.keys as string[]) : []);
  ctx.log(`${ctx.path}: ${sorted.length} version(s), newest first`);
  sorted.forEach((v, i) => {
    const now = keysOf(v.metadata);
    const before = sorted[i + 1] ? keysOf(sorted[i + 1].metadata) : new Set<string>();
    const delta = [...[...now].filter((k) => !before.has(k)).map((k) => `+${k}`), ...[...before].filter((k) => !now.has(k)).map((k) => `-${k}`)];
    const note = v.metadata?.restored_from ? ` (rollback to v${v.metadata.restored_from})` : "";
    ctx.log(`  v${String(v.version).padEnd(3)} ${v.created_at.slice(0, 16).replace("T", " ")}  ${String(now.size).padStart(2)} keys  ${delta.join(" ")}${note}`);
  });
  return 0;
}

export async function diff(ctx: Ctx, a: string | undefined, b?: string): Promise<number> {
  const from = await version(ctx, versionArg(a));
  const to = b ? await version(ctx, versionArg(b)) : await latest(ctx);
  if (!to) throw new Error(`${ctx.path} has no versions`);
  const lines = diffKeys(parseEnv(from.value), parseEnv(to.value));
  ctx.log(`v${from.version} → v${to.version}${lines.length ? "" : ": no differences"}`);
  for (const l of lines) ctx.log(`  ${l}`);
  return 0;
}

export async function rollback(ctx: Ctx, v: string | undefined): Promise<number> {
  const old = await version(ctx, versionArg(v));
  const saved = await store(ctx, old.value, { restored_from: old.version });
  ctx.log(`restored v${old.version} as v${saved.version} of ${ctx.path}`);
  return 0;
}

export async function run(ctx: Ctx, cmd: string[], v?: string): Promise<number> {
  if (!cmd.length) throw new Error("usage: envsnap run [--version N] -- <command> [args]");
  const bundle = v ? await version(ctx, versionArg(v)) : await latest(ctx);
  if (!bundle) throw new Error(`${ctx.path} has no versions: envsnap push first`);
  const env: NodeJS.ProcessEnv = { ...process.env, ...Object.fromEntries(parseEnv(bundle.value)) };
  delete env.ONECLAW_AGENT_API_KEY; // the app gets its own env, not envsnap's vault key
  return new Promise((resolve, reject) => {
    const child = spawn(cmd[0], cmd.slice(1), { env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

export async function main(argv: string[], log: (s: string) => void = console.log): Promise<number> {
  const dash = argv.indexOf("--");
  const [args, cmd] = dash < 0 ? [argv, []] : [argv.slice(0, dash), argv.slice(dash + 1)];
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const project = flag("--project") ?? process.env.ENVSNAP_PROJECT ?? basename(process.cwd());
  const ver = flag("--version");
  const [command, ...rest] = args;
  if (!PROJECT.test(project)) throw new Error(`project name must match ${PROJECT}, got ${JSON.stringify(project)}`);
  const key = process.env.ONECLAW_AGENT_API_KEY;
  const vault = process.env.ONECLAW_VAULT_ID ?? "";
  if (!key) throw new Error("missing ONECLAW_AGENT_API_KEY (see .env.example)");
  if (!UUID.test(vault)) throw new Error("ONECLAW_VAULT_ID must be a vault UUID (see .env.example)");
  let client: Client | undefined;
  const ctx: Ctx = {
    // Lazy: the SDK swaps the key for a token on creation, so bad input must not even get that far.
    get c() {
      return (client ??= createClient({ baseUrl: process.env.ONECLAW_BASE_URL ?? "https://api.1claw.co", apiKey: key }));
    },
    vault,
    path: `envsnap/${project}`,
    log,
  };
  switch (command) {
    case "push": return push(ctx, rest[0]);
    case "log": return history(ctx);
    case "diff": return diff(ctx, rest[0], rest[1]);
    case "rollback": return rollback(ctx, rest[0]);
    case "run": return run(ctx, cmd, ver);
    default:
      log("usage: envsnap <push [file] | log | diff <a> [b] | rollback <v> | run [--version N] -- <cmd>> [--project name]");
      return 2;
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  // Credentials come from the environment, or from the .env next to this install (so `envsnap` works from any folder).
  const own = fileURLToPath(new URL("../.env", import.meta.url));
  if (!process.env.ONECLAW_AGENT_API_KEY && existsSync(own)) process.loadEnvFile(own);
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: Error) => {
      console.error(`envsnap: ${err.message}`);
      process.exit(1);
    },
  );
}
