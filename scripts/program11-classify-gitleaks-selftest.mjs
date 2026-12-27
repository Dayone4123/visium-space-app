import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./program11-classify-gitleaks.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "vizium-classifier-"));
const file = join(dir, "test-input.json");
const marker = "synthetic-private-marker";

function check(input, status) {
  if (input !== undefined) writeFileSync(file, input, { mode: 0o600 });
  const result = spawnSync(process.execPath, [script, file], { encoding: "utf8" });
  assert.equal(result.status, status);
  assert.ok(!(result.stdout + result.stderr).includes(marker));
  if (status === 1) assert.ok(!result.stdout.includes("gitleaks_summary"));
  return result.stdout;
}

try {
  check(undefined, 1);
  check('{"invalid":"' + marker, 1);
  check("{}", 1);
  check("[null]", 1);
  assert.match(check("[]", 0), /total=0 public_anon=0 review=0/);
  const hits = [".env.local", "anon_key", "consent-pack", "other"].map(name => ({
    File: marker + "/" + name, RuleID: marker, Match: marker, Secret: marker,
  }));
  const output = check("\uFEFF" + JSON.stringify(hits), 2);
  assert.match(output, /total=4 public_anon=0 review=4/);
  assert.equal(output.match(/class=REVIEW/g)?.length, hits.length);
  console.log("PASS missing, invalid and empty reports, filename exceptions, redacted output");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
