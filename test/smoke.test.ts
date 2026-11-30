// The one live test (ONECLAW_SMOKE=1, real agent key in .env). About 6 1Claw calls.
// Uses its own project name, so it never touches your real bundles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../src/envsnap.ts";

test("live: push twice, log, diff", { skip: process.env.ONECLAW_SMOKE !== "1" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "envsnap-smoke-"));
  const lines: string[] = [];
  const cli = (...a: string[]) => main([...a, "--project", "smoke-test"], (s) => lines.push(s));
  writeFileSync(join(dir, "1.env"), `RUN=${Date.now()}\nA=1\n`);
  writeFileSync(join(dir, "2.env"), `RUN=${Date.now()}\nB=2\n`);
  assert.equal(await cli("push", join(dir, "1.env")), 0);
  assert.equal(await cli("push", join(dir, "2.env")), 0);
  assert.equal(await cli("log"), 0);
  assert.match(lines.join("\n"), /\+B -A/);
});
