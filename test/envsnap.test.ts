import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fakeApi } from "./fake.ts";
import { main, parseEnv, diffKeys } from "../src/envsnap.ts";

const dir = mkdtempSync(join(tmpdir(), "envsnap-"));
const file = (name: string, text: string) => (writeFileSync(join(dir, name), text), join(dir, name));
async function cli(...argv: string[]) {
  const lines: string[] = [];
  const code = await main([...argv, "--project", "app"], (s) => lines.push(s));
  return { code, out: lines.join("\n") };
}
const V1 = "# app\nDB_URL=postgres://u:hunter2@db/app\nexport STRIPE_KEY='sk_test_aaa'\nDEBUG=1 # comment\n";
const V2 = "DB_URL=postgres://u:NEWPASS@db/app\nSTRIPE_KEY='sk_test_aaa'\nSENTRY_DSN=\"https://k@sentry/1\"\n";
const VALUES = ["hunter2", "NEWPASS", "sk_test_aaa", "sentry/1"];

test("parseEnv: comments, export, quotes, inline comments; bad lines rejected without echoing them", () => {
  assert.deepEqual([...parseEnv(V1)], [["DB_URL", "postgres://u:hunter2@db/app"], ["STRIPE_KEY", "sk_test_aaa"], ["DEBUG", "1"]]);
  assert.throws(() => parseEnv("OK=1\nsecret-without-equals hunter2"), (e: Error) => e.message === "line 2 is not KEY=VALUE");
});

test("diffKeys reports names only", () => {
  assert.deepEqual(diffKeys(parseEnv(V1), parseEnv(V2)), ["~ DB_URL", "- DEBUG", "+ SENTRY_DSN"]);
});

test("push, log, diff, rollback: history kept, values never printed", async () => {
  const { store } = fakeApi();
  const a = file("a.env", V1), b = file("b.env", V2);
  let r = await cli("push", a);
  assert.match(r.out, /pushed envsnap\/app v1 \(3 keys\)/);
  assert.match((await cli("push", a)).out, /no changes: envsnap\/app is still v1/);
  r = await cli("push", b);
  assert.match(r.out, /v2[\s\S]*~ DB_URL[\s\S]*- DEBUG[\s\S]*\+ SENTRY_DSN/);
  assert.equal(store.get("envsnap/app")![1].metadata.file, "b.env");
  assert.deepEqual(store.get("envsnap/app")![1].metadata.keys, ["DB_URL", "SENTRY_DSN", "STRIPE_KEY"]);

  const diff = await cli("diff", "1");
  assert.match(diff.out, /v1 → v2/);
  r = await cli("rollback", "1");
  assert.match(r.out, /restored v1 as v3/);
  assert.equal(store.get("envsnap/app")![2].value, V1);

  const log = await cli("log");
  assert.match(log.out, /3 version\(s\)/);
  assert.match(log.out, /v3 .* \+DEBUG -SENTRY_DSN \(rollback to v1\)/);
  assert.match(log.out, /v1 .* \+DB_URL \+DEBUG \+STRIPE_KEY/);

  for (const out of [diff.out, log.out, r.out]) for (const v of VALUES) assert.ok(!out.includes(v), `printed ${v}`);
});

test("log reads metadata only: no value is decrypted", async () => {
  const { calls } = fakeApi();
  await cli("push", file("c.env", V1));
  calls.length = 0;
  await cli("log");
  assert.deepEqual(calls.filter((c) => !c.includes("/auth/")), ["GET /v1/vaults/11111111-1111-4111-8111-111111111111/secret-versions/envsnap/app"]);
});

test("run: child gets the bundle, not envsnap's vault key; exit code passes through", async () => {
  fakeApi();
  await cli("push", file("d.env", "GREETING=hi\n"));
  const out = file("out.txt", "");
  const code = await main(["run", "--project", "app", "--", process.execPath, "-e",
    `require("fs").writeFileSync(${JSON.stringify(out)}, process.env.GREETING + "|" + (process.env.ONECLAW_AGENT_API_KEY ?? "none")); process.exit(7)`], () => {});
  assert.equal(code, 7);
  assert.equal((await import("node:fs")).readFileSync(out, "utf8"), "hi|none");
});

test("bad input is rejected before any API call", async () => {
  const { calls } = fakeApi();
  await assert.rejects(main(["rollback", "x", "--project", "app"], () => {}), /positive integer/);
  await assert.rejects(main(["log", "--project", "../admin"], () => {}), /project name/);
  await assert.rejects(cli("push", file("bad.env", "not an env line")), /line 1 is not KEY=VALUE/);
  assert.deepEqual(calls, []);
});

test("402 stops with a clear message", async () => {
  fakeApi({ status: 402 });
  await assert.rejects(cli("log"), (e: any) => e.status === 402 && /not retrying/.test(e.message));
});
