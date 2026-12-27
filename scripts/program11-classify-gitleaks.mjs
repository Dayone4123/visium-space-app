#!/usr/bin/env node
/** Triage locally. Keep report values, filenames and arbitrary rule text out of logs. */
import { readFileSync } from "node:fs";

try {
  const report = JSON.parse(readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, ""));
  if (!Array.isArray(report)) throw new Error();

  // A file containing a public client key may also contain private credentials.
  // Never dismiss findings by filename. Row numbers refer to the local JSON array.
  for (const [index, row] of report.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error();
    console.log(`hit index=${index} class=REVIEW`);
  }
  console.log(`gitleaks_summary total=${report.length} public_anon=0 review=${report.length}`);
  if (report.length) process.exitCode = 2;
} catch {
  // Parser errors may contain fragments of the report.
  console.error("gitleaks_error invalid_or_unreadable_report");
  process.exitCode = 1;
}
