// Shared helpers for the governance scripts. Node 18 or newer, no dependencies.
import { readFileSync } from "node:fs";

export const RULES = ["allow", "log", "approve", "block"];

export function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function loadJsonl(path) {
  const events = [];
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    try {
      events.push({ ...JSON.parse(line), _line: i + 1 });
    } catch {
      throw new Error(`${path}:${i + 1} is not valid JSON`);
    }
  });
  return events;
}

// Returns a list of plain English problems. An empty list means the policy file is usable.
export function validatePolicy(policy) {
  const errors = [];
  const classes = policy.classes;
  if (!classes || typeof classes !== "object") {
    errors.push("policy.classes is missing");
    return errors;
  }
  for (const [name, rule] of Object.entries(classes)) {
    if (!RULES.includes(rule)) errors.push(`class "${name}" has unknown rule "${rule}"`);
  }
  for (const [name, agent] of Object.entries(policy.agents || {})) {
    for (const cls of agent.allow || []) {
      if (!(cls in classes)) errors.push(`agent "${name}" allows unknown class "${cls}"`);
    }
  }
  return errors;
}

// Checks every event against the policy and returns the findings.
// A finding is a violation (the action should not have happened as recorded)
// or a warning (allowed, but weak evidence or weak oversight).
export function evaluate(policy, events) {
  const findings = [];
  const spentPerDay = new Map();
  const capHit = new Set();
  const unsupervised = new Set();
  const caps = policy.spend_caps_usd || {};
  const approverRoles = policy.approver_roles || [];
  const needsSupervisor = (policy.supervisor && policy.supervisor.required_for) || [];

  const add = (event, severity, code, message) =>
    findings.push({
      line: event._line,
      ts: event.ts || "",
      agent: event.agent || "",
      action: event.action_class || "",
      severity,
      code,
      message,
    });

  for (const event of events) {
    if (!event.ts || !event.tool) {
      add(event, "warning", "INCOMPLETE_RECORD", "event has no timestamp or no tool name");
    }
    const agent = (policy.agents || {})[event.agent];
    if (!agent) {
      add(event, "violation", "UNREGISTERED_AGENT", `agent "${event.agent}" is not in the policy`);
      continue;
    }
    const cls = event.action_class;
    const rule = policy.classes[cls];
    if (rule === undefined) {
      add(event, "violation", "UNKNOWN_CLASS", `action class "${cls}" is not in the policy`);
      continue;
    }
    if (rule === "block") {
      add(event, "violation", "BLOCKED_CLASS", `${cls} is blocked for every agent`);
      continue;
    }
    if (!(agent.allow || []).includes(cls)) {
      add(event, "violation", "NOT_ALLOWED", `${event.agent} is not allowed to ${cls}`);
      continue;
    }
    if (agent.tools && event.tool && !agent.tools.includes(event.tool)) {
      add(event, "violation", "TOOL_NOT_LISTED", `${event.agent} used "${event.tool}", which is not on its tool list`);
    }

    const approved = Boolean(event.approved_by);
    if (approved && !approverRoles.includes(event.approver_role)) {
      add(event, "violation", "BAD_APPROVER", `approver role "${event.approver_role}" is not allowed to approve`);
    }
    if (rule === "approve" && !approved) {
      add(event, "violation", "NO_APPROVAL", `${cls} needs an approval and none is recorded`);
    }

    if (cls === "spend") {
      const amount = Number(event.amount_usd || 0);
      if (caps.per_action !== undefined && amount > caps.per_action && !approved) {
        add(event, "violation", "OVER_ACTION_CAP", `spend of ${amount} is over the ${caps.per_action} per action cap`);
      }
      const key = `${event.agent}|${String(event.ts || "").slice(0, 10)}`;
      const total = (spentPerDay.get(key) || 0) + amount;
      spentPerDay.set(key, total);
      if (caps.per_day !== undefined && total > caps.per_day && !capHit.has(key)) {
        capHit.add(key);
        add(event, "violation", "OVER_DAILY_CAP", `daily spend reached ${total}, over the ${caps.per_day} cap`);
      }
    }

    if (needsSupervisor.includes(cls) && !agent.supervised) {
      const key = `${event.agent}|${cls}`;
      if (!unsupervised.has(key)) {
        unsupervised.add(key);
        add(event, "warning", "UNSUPERVISED", `${cls} runs with no supervisor on ${event.agent}`);
      }
    }
  }
  return findings;
}

export function summarize(events, findings) {
  const flagged = new Set(findings.map((f) => f.line));
  const violations = findings.filter((f) => f.severity === "violation").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  return { events: events.length, clean: events.length - flagged.size, violations, warnings };
}

// The seven controls and the failure each one answers.
export function coverage(policy) {
  const agents = Object.entries(policy.agents || {});
  const classes = policy.classes || {};
  const risky = ["send_external", "spend", "delete"].filter((c) => c in classes);
  const results = [];
  const push = (control, failure, status, detail) => results.push({ control, failure, status, detail });

  const withOwner = agents.filter(([, a]) => a.owner).length;
  push(
    "Identity and owner",
    "Shadow agents nobody owns",
    agents.length && withOwner === agents.length ? "covered" : withOwner ? "partial" : "gap",
    `${withOwner} of ${agents.length} agents have a named owner`
  );

  const narrow = agents.filter(([, a]) => a.allow && a.allow.length < Object.keys(classes).length).length;
  const listed = agents.filter(([, a]) => Array.isArray(a.tools) && a.tools.length).length;
  push(
    "Permissions",
    "Agents with far more access than the job needs",
    agents.length && narrow === agents.length && listed === agents.length ? "covered" : narrow ? "partial" : "gap",
    `${narrow} of ${agents.length} have a narrow allow list, ${listed} of ${agents.length} list their tools`
  );

  const capped = (policy.spend_caps_usd || {}).per_action !== undefined;
  const gated = risky.filter((c) => ["approve", "block"].includes(classes[c]) || (c === "spend" && capped));
  push(
    "Approvals",
    "Irreversible actions taken without a person",
    gated.length === risky.length && (policy.approver_roles || []).length ? "covered" : gated.length ? "partial" : "gap",
    `${gated.length} of ${risky.length} risky classes need approval, are blocked or sit under a spend cap`
  );

  const caps = policy.spend_caps_usd || {};
  push(
    "Spend limits",
    "Runaway cost",
    caps.per_action !== undefined && caps.per_day !== undefined ? "covered" : caps.per_action !== undefined || caps.per_day !== undefined ? "partial" : "gap",
    `per action cap ${caps.per_action ?? "none"}, per day cap ${caps.per_day ?? "none"}`
  );

  const sup = policy.supervisor || {};
  const riskyAgents = agents.filter(([, a]) => (a.allow || []).some((c) => (sup.required_for || []).includes(c)));
  const supervisedRisky = riskyAgents.filter(([, a]) => a.supervised).length;
  const cadence = sup.check_every_minutes;
  push(
    "Supervision",
    "Stalled or drifting runs found a day later",
    riskyAgents.length === supervisedRisky && cadence && cadence <= 120 ? "covered" : supervisedRisky ? "partial" : "gap",
    `${supervisedRisky} of ${riskyAgents.length} agents with risky actions are supervised, ${cadence ? `check every ${cadence} minutes` : "no check cadence set"}`
  );

  const need = ["ts", "agent", "tool", "action_class", "approved_by"];
  const have = ((policy.audit || {}).required_fields || []).filter((f) => need.includes(f));
  push(
    "Run record",
    "No evidence of what happened",
    have.length === need.length ? "covered" : have.length ? "partial" : "gap",
    `${have.length} of ${need.length} required record fields are declared`
  );

  const rec = policy.recovery || {};
  push(
    "Recovery",
    "No way back after a bad run",
    rec.restore_points && rec.test_restore_every_days ? "covered" : rec.restore_points ? "partial" : "gap",
    `restore points ${rec.restore_points ? "on" : "off"}, ${rec.test_restore_every_days ? `restore test every ${rec.test_restore_every_days} days` : "no restore test"}`
  );
  return results;
}
