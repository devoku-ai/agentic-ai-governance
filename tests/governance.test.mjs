import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, coverage, validatePolicy, summarize } from "../lib.mjs";

const policy = {
  classes: { read: "allow", send_external: "approve", spend: "log", delete: "approve", admin: "block" },
  approver_roles: ["Manager"],
  spend_caps_usd: { per_action: 100, per_day: 150 },
  supervisor: { required_for: ["send_external"], check_every_minutes: 60 },
  agents: {
    a: { owner: "ops", supervised: true, allow: ["read", "send_external", "spend"], tools: ["mail", "bank"] },
    b: { owner: "ops", supervised: false, allow: ["read", "send_external"], tools: ["mail"] },
  },
};

const ev = (extra, n = 1) => ({ ts: "2026-12-08T10:00:00Z", tool: "mail", _line: n, ...extra });
const codes = (events) => evaluate(policy, events).map((f) => f.code);

test("a clean read produces no findings", () => {
  assert.deepEqual(codes([ev({ agent: "a", action_class: "read" })]), []);
});

test("send_external without an approval is a violation", () => {
  assert.deepEqual(codes([ev({ agent: "a", action_class: "send_external" })]), ["NO_APPROVAL"]);
});

test("an approval from a role outside the approver list is rejected", () => {
  const e = ev({ agent: "a", action_class: "send_external", approved_by: "x", approver_role: "Member" });
  assert.deepEqual(codes([e]), ["BAD_APPROVER"]);
});

test("unregistered agents and disallowed classes are violations", () => {
  assert.deepEqual(codes([ev({ agent: "ghost", action_class: "read" })]), ["UNREGISTERED_AGENT"]);
  assert.deepEqual(codes([ev({ agent: "a", action_class: "delete" })]), ["NOT_ALLOWED"]);
});

test("a tool outside the agent tool list is flagged", () => {
  assert.deepEqual(codes([ev({ agent: "a", action_class: "read", tool: "crm" })]), ["TOOL_NOT_LISTED"]);
});

test("spend over the action cap needs approval, and approval clears it", () => {
  const over = ev({ agent: "a", tool: "bank", action_class: "spend", amount_usd: 120 });
  assert.deepEqual(codes([over]), ["OVER_ACTION_CAP"]);
  const ok = { ...over, approved_by: "m", approver_role: "Manager" };
  assert.deepEqual(codes([ok]), []);
});

test("daily spend cap fires once, on the event that crosses it", () => {
  const spend = (n) => ev({ agent: "a", tool: "bank", action_class: "spend", amount_usd: 80 }, n);
  assert.deepEqual(codes([spend(1), spend(2), spend(3)]), ["OVER_DAILY_CAP"]);
});

test("risky actions on an unsupervised agent warn once", () => {
  const e = (n) => ev({ agent: "b", action_class: "send_external", approved_by: "m", approver_role: "Manager" }, n);
  assert.deepEqual(codes([e(1), e(2)]), ["UNSUPERVISED"]);
});

test("a blocked class is a violation even when allowed for the agent", () => {
  const p = structuredClone(policy);
  p.agents.a.allow.push("admin");
  const f = evaluate(p, [ev({ agent: "a", action_class: "admin" })]);
  assert.deepEqual(f.map((x) => x.code), ["BLOCKED_CLASS"]);
});

test("summarize counts clean events by line", () => {
  const events = [ev({ agent: "a", action_class: "read" }, 1), ev({ agent: "ghost", action_class: "read" }, 2)];
  const s = summarize(events, evaluate(policy, events));
  assert.deepEqual(s, { events: 2, clean: 1, violations: 1, warnings: 0 });
});

test("validatePolicy reports unknown rules and unknown classes", () => {
  const bad = { classes: { read: "maybe" }, agents: { x: { allow: ["write"] } } };
  assert.equal(validatePolicy(bad).length, 2);
});

test("coverage marks an empty policy as all gaps", () => {
  const r = coverage({ classes: { read: "allow", delete: "allow" }, agents: { x: { allow: ["read", "delete"] } } });
  assert.equal(r.filter((x) => x.status === "covered").length, 0);
});

test("an agent with no owner counts against the identity control", () => {
  const r = coverage({ classes: { read: "allow" }, agents: { x: { allow: ["read"] }, y: { owner: "ops", allow: ["read"] } } });
  assert.equal(r[0].status, "partial");
});

test("a blocked class is flagged as blocked even when the agent never listed it", () => {
  assert.deepEqual(codes([ev({ agent: "a", action_class: "admin" })]), ["BLOCKED_CLASS"]);
});
