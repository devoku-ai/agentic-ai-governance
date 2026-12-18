#!/usr/bin/env node
// Checks an agent action log against a permission policy.
import { loadJson, loadJsonl, validatePolicy, evaluate, summarize } from "./lib.mjs";

const HELP = `Usage: node audit.mjs <policy.json> <events.jsonl> [options]

Options:
  --format table|json   Output format, default table
  --fail-on LEVEL       Exit 1 when a finding of this level exists: violation (default), warning or never
  --agent NAME          Only report findings for one agent
  --help                Show this message`;

function parseArgs(argv) {
  const opts = { format: "table", failOn: "violation", agent: null, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help") opts.help = true;
    else if (a === "--format") opts.format = argv[++i];
    else if (a === "--fail-on") opts.failOn = argv[++i];
    else if (a === "--agent") opts.agent = argv[++i];
    else opts.files.push(a);
  }
  return opts;
}

function table(findings) {
  const rows = [["Line", "Agent", "Action", "Level", "Code", "Finding"]];
  for (const f of findings) rows.push([String(f.line), f.agent, f.action, f.severity, f.code, f.message]);
  const out = rows.map((r) => `| ${r.join(" | ")} |`);
  out.splice(1, 0, `|${rows[0].map(() => "---").join("|")}|`);
  return out.join("\n");
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || opts.files.length !== 2) {
  console.log(HELP);
  process.exit(opts.help ? 0 : 2);
}

try {
  const policy = loadJson(opts.files[0]);
  const problems = validatePolicy(policy);
  if (problems.length) {
    console.error("Policy problems:\n" + problems.map((p) => `  ${p}`).join("\n"));
    process.exit(2);
  }
  const events = loadJsonl(opts.files[1]);
  let findings = evaluate(policy, events);
  if (opts.agent) findings = findings.filter((f) => f.agent === opts.agent);
  const summary = summarize(events, findings);

  if (opts.format === "json") {
    console.log(JSON.stringify({ summary, findings }, null, 2));
  } else {
    console.log(table(findings));
    console.log(
      `\n${summary.events} events, ${summary.clean} clean, ${summary.violations} violations, ${summary.warnings} warnings`
    );
  }
  const failed =
    (opts.failOn === "violation" && summary.violations > 0) ||
    (opts.failOn === "warning" && summary.violations + summary.warnings > 0);
  process.exit(failed ? 1 : 0);
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
