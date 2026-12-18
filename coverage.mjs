#!/usr/bin/env node
// Scores a permission policy against the seven governance controls.
import { loadJson, validatePolicy, coverage } from "./lib.mjs";

const file = process.argv[2];
if (!file || file === "--help") {
  console.log("Usage: node coverage.mjs <policy.json>");
  process.exit(file ? 0 : 2);
}

try {
  const policy = loadJson(file);
  const problems = validatePolicy(policy);
  if (problems.length) {
    console.error("Policy problems:\n" + problems.map((p) => `  ${p}`).join("\n"));
    process.exit(2);
  }
  const results = coverage(policy);
  console.log("| Control | Answers | Status | Detail |");
  console.log("|---|---|---|---|");
  for (const r of results) console.log(`| ${r.control} | ${r.failure} | ${r.status} | ${r.detail} |`);
  const covered = results.filter((r) => r.status === "covered").length;
  console.log(`\n${covered} of ${results.length} controls covered`);
  process.exit(covered === results.length ? 0 : 1);
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
