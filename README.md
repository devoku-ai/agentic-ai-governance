# Agentic AI Governance

<p align="center">
  <a href="https://www.devoku.com/">
    <img src="assets/banner.webp" alt="Agentic AI Governance banner" />
  </a>
</p>

[Agentic AI governance](https://www.devoku.com/agentic-ai-platform/governance) is the set of rules that decides what an AI agent may do, who can see what it did, and who steps in when it goes wrong. Most small teams and agencies already let staff run agents. Far fewer can answer three plain questions: what can each agent touch, what did it do last night, and who approved the risky parts.

This repo gives you a permission policy format and two small Node scripts that turn those questions into checks. `audit.mjs` reads a log of agent actions and flags every action the policy does not allow. `coverage.mjs` scores the policy itself against seven controls, so you can see the holes before an agent finds them. Both run on Node 18 or newer with no dependencies and call no model.

The examples also show how each control maps onto Devoku, the platform where every agent runs on an always on Devoku computer, and one computer can run many agents. The scripts do not depend on it.

## Contents

- [Quickstart](#quickstart)
- [An agentic AI governance framework in seven controls](#an-agentic-ai-governance-framework-in-seven-controls)
- [The permission ladder](#the-permission-ladder)
- [Agentic AI governance challenges](#agentic-ai-governance-challenges)
- [Audit an action log](#audit-an-action-log)
- [Score the policy](#score-the-policy)
- [AI workflow automation governance](#ai-workflow-automation-governance)
- [Agentic AI features and governance](#agentic-ai-features-and-governance)
- [Options](#options)
- [Common errors](#common-errors)
- [Run the tests](#run-the-tests)
- [FAQ](#faq)

## Quickstart

```bash
git clone https://github.com/devoku-ai/agentic-ai-governance
cd agentic-ai-governance
node audit.mjs policy.example.json events.example.jsonl
node coverage.mjs policy.example.json
```

The first command checks 24 sample events against the sample policy and prints the findings. The second scores the policy. Both exit with code 1 when they find a problem, so you can run them in CI or from a scheduled job.

## An agentic AI governance framework in seven controls

An agentic AI governance framework only works if every layer answers a failure you have actually seen. This one has seven controls. `coverage.mjs` checks each of them.

| Control | The failure it answers | What the policy file holds |
|---|---|---|
| Identity and owner | Shadow agents nobody owns | An `owner` on every agent |
| Permissions | Agents with far more access than the job needs | An `allow` list of action classes and a `tools` list |
| Approvals | Irreversible actions taken without a person | A rule per class and a list of `approver_roles` |
| Spend limits | Runaway cost | `spend_caps_usd` per action and per day |
| Supervision | Stalled or drifting runs found a day later | `supervisor.required_for` and a check cadence |
| Run record | No evidence of what happened | `audit.required_fields` |
| Recovery | No way back after a bad run | `recovery.restore_points` and a restore test |

Write the policy before you write the first agent. A policy written after an incident tends to describe the incident, not the next one.

## The permission ladder

Every action an agent takes falls into a class. Each class gets one of four rules. The scripts check the record against these rules, they do not enforce them. This is the core of the agentic AI permission control framework in this repo.

| Rule | What the policy says | Typical classes |
|---|---|---|
| `allow` | The action may run and nothing extra needs keeping | `read` |
| `log` | The action may run and must appear in the run record | `write`, `spend` |
| `approve` | The action needs a named approver from an allowed role | `send_external`, `delete` |
| `block` | The action is refused for every agent, and any record of it is a violation | `change_permissions` |

Classes are about blast radius, not about tools. Reading a customer list and emailing it to a client are different classes even when one tool does both. Then each agent gets an allow list of classes and a list of tools, so a price watcher that can read and write a spreadsheet has no route to the mailbox at all.

```json
"invoice-chaser": {
  "owner": "finance",
  "supervised": true,
  "allow": ["read", "write", "send_external"],
  "tools": ["accounting", "mailbox"]
}
```

Spend is handled by caps instead of a blanket approval. A renewal under the per action cap runs and is logged. Anything over the cap needs an approval, and a daily cap catches many small purchases that add up.

## Agentic AI governance challenges

Most agentic AI governance challenges look small on the day they start. These are the ones that show up first on teams of 5 to 50 people, and the control that answers each.

| Challenge | What it looks like | Control |
|---|---|---|
| Shadow agents | A test agent keeps running after the person who made it moves on | Identity and owner |
| Access creep | An agent built to read a sheet gets a mailbox login "just for now" | Permissions |
| Silent irreversible actions | An agent deletes duplicates and takes real mail with them | Approvals |
| Cost surprises | Renewals or API calls add up over a weekend | Spend limits |
| Stalls nobody sees | A run hangs at 2 a.m. and the report is a day late | Supervision |
| No evidence | Someone asks what happened and the answer is a shrug | Run record |
| No undo | A bad run overwrites files and there is nothing to go back to | Recovery |
| Approval theatre | A person clicks yes without a role that lets them decide | Approvals, with approver roles |

The last row is why `audit.mjs` checks the approver's role and not only that an approval exists. For how Devoku handles roles, caps and run records, see [agentic AI governance](https://www.devoku.com/agentic-ai-platform/governance/) on its site.

## Audit an action log

An event is one line of JSON with a timestamp, the agent, the tool, the action class and an optional approver.

```json
{"ts":"2026-12-08T11:40:19Z","agent":"domain-renewer","tool":"registrar","action_class":"spend","target":"renew premium domain","amount_usd":420}
```

Run the audit on the sample log:

```bash
node audit.mjs policy.example.json events.example.jsonl
```

```text
| Line | Agent | Action | Level | Code | Finding |
|---|---|---|---|---|---|
| 7 | quote-drafter | send_external | violation | NO_APPROVAL | send_external needs an approval and none is recorded |
| 7 | quote-drafter | send_external | warning | UNSUPERVISED | send_external runs with no supervisor on quote-drafter |
| 11 | inbox-router | delete | violation | NOT_ALLOWED | inbox-router is not allowed to delete |
| 14 | price-watcher | read | violation | TOOL_NOT_LISTED | price-watcher used "crm", which is not on its tool list |
| 18 | domain-renewer | spend | violation | OVER_DAILY_CAP | daily spend reached 270, over the 250 cap |
| 19 | domain-renewer | spend | violation | OVER_ACTION_CAP | spend of 420 is over the 100 per action cap |
| 21 | invoice-chaser | send_external | violation | BAD_APPROVER | approver role "Member" is not allowed to approve |
| 22 | tmp-test-agent | read | violation | UNREGISTERED_AGENT | agent "tmp-test-agent" is not in the policy |
| 23 | price-watcher | write | warning | INCOMPLETE_RECORD | event has no timestamp or no tool name |
| 24 | inbox-router | change_permissions | violation | BLOCKED_CLASS | change_permissions is blocked for every agent |

24 events, 15 clean, 8 violations, 2 warnings
```

Three things to notice. The quote drafter sent an email to a prospect with no approval, and it also has no supervisor, so the same line produces a violation and a warning. The domain renewer did nothing wrong on the first three purchases, but together they crossed the daily cap, so the finding lands on the event that crossed it and fires once. And the last line is a class that is blocked for every agent. It is reported as blocked, not as a missing permission, because no allow list can grant it.

Use `--agent domain-renewer` to focus on one agent, `--format json` to feed another tool, and `--fail-on warning` for a stricter gate.

## Score the policy

Auditing a log tells you what already happened. Scoring the policy tells you what could.

```bash
node coverage.mjs policy.example.json
```

```text
| Control | Answers | Status | Detail |
|---|---|---|---|
| Identity and owner | Shadow agents nobody owns | covered | 5 of 5 agents have a named owner |
| Permissions | Agents with far more access than the job needs | covered | 5 of 5 have a narrow allow list, 5 of 5 list their tools |
| Approvals | Irreversible actions taken without a person | covered | 3 of 3 risky classes need approval, are blocked or sit under a spend cap |
| Spend limits | Runaway cost | covered | per action cap 100, per day cap 250 |
| Supervision | Stalled or drifting runs found a day later | partial | 2 of 3 agents with risky actions are supervised, check every 60 minutes |
| Run record | No evidence of what happened | covered | 5 of 5 required record fields are declared |
| Recovery | No way back after a bad run | covered | restore points on, restore test every 30 days |

6 of 7 controls covered
```

The one partial result is the quote drafter again, which can email prospects with no supervisor. The audit and the score agree, which is the point. Try the same command on `policy.weak.example.json`, a policy that allows everything, to see all seven controls come back as gaps or partials.

Passing the score is not the same as being safe. It checks that a control is written down, not that it works. Pair it with a real audit of real logs.

## AI workflow automation governance

AI workflow automation governance is the same framework applied to jobs that run on a schedule. A scheduled agent has no person watching when it starts, so the rules have to be in the job, not in someone's head. Before a scheduled agent job goes live, check that it has:

1. **An owner.** One named person or team, not "ops".
2. **A stop condition.** The agent knows when the job is done, for example the invoice shows as paid.
3. **A class list.** The job needs `read` and `write`. If it also needs `send_external`, say why.
4. **A spend cap.** Even if the job should never spend anything, set the cap to 0.
5. **A supervisor.** A second agent that checks the first on a cadence and restarts a stalled run.
6. **An approver.** For any `approve` class, a role that can say yes, and a way for them to be asked.
7. **A record you will read.** A summary in chat each run, plus the run record behind it.
8. **A way back.** Restore points for the machine the job runs on, and a restore you have actually tried.

Teams that already have [AI agent supervisors](https://www.devoku.com/ai-agents/supervisor) in place tend to find items 5 and 7 are the cheapest wins. For a first pilot, pick a job where a wrong action is easy to spot and easy to undo, then widen the allow list one class at a time. The sibling repo [ai-agent-automation](https://github.com/devoku-ai/ai-agent-automation) lints job specs for items 2 and 5.

## Agentic AI features and governance

Features and governance are not two lists. A feature that cannot be watched, limited or undone is a liability for a team. When you compare platforms, ask the governance question of every feature:

1. Can a manager open an agent's workspace and see what it did, without asking the person who set it up?
2. Can you limit which tools and logins an agent can reach?
3. Does a stalled run restart on its own, and is each check logged?
4. Can you bring your own model key, and does the vendor add a markup on it?
5. Is there a restore point to go back to, and can you test it?
6. Is the cost per computer or per agent? One computer running many agents changes the maths.

Here is how that maps onto the [agentic AI platform](https://www.devoku.com/agentic-ai-platform/) Devoku runs:

| Control | What Devoku gives you | Where it stops |
|---|---|---|
| Identity and owner | Agents live in a team with Owner, Admin and Manager roles, plus SSO | Naming an owner for each job is still your policy |
| Permissions | Logins live in Devoku Secrets, so a job gets only the credentials you add | The allow list of action classes is something you write into the job rules |
| Approvals | Roles decide who can open and steer an agent's workspace | Per action approvals are a rule you give the agent and check in the log |
| Spend limits | Spend and computer caps for the team | Per class caps like the ones in this repo are yours to add |
| Supervision | A supervisor agent checks a run every 60 minutes by default and restarts a stalled one | Cadence and scope are settings you choose |
| Run record | Each turn stores the model, the tools called and the tokens used, and the chat shows the summary | Retention and review habits are yours |
| Recovery | Restore points for the computer, so a bad run can be rolled back | A restore you have never tested is a hope |

Owners, Admins and Managers can open a team member's agent workspace, read only or read and write, which is what makes the first question on the list a yes. See [AI agents for teams](https://www.devoku.com/ai-agents/teams) for how roles are set up. Agents can also be watched in a live browser when a task needs a logged in site, and you can take over when a login needs a person. The [pricing page](https://www.devoku.com/pricing/) lists the plans.

<p align="center">
  <img src="assets/supervisor-report.png" alt="A chat with a supervisor agent called Price logger supervisor. It reports that three scheduled runs of the agent it watches were missed, lists the runs that were on time and the ones that were missed, and notes that its own key cannot read the Automator status directly." width="760" />
</p>

*A supervisor agent checking a test agent that runs every 10 minutes. The schedule had been stopped on purpose for a while, and the supervisor found the three missed runs from the chat history. It also reports that its own key cannot read the Automator status, which is the kind of limit a policy should set.*

Devoku does not replace a policy. It gives you the places to enforce one, and this repo gives you a way to check that the policy and the log still agree. Governance tools are not legal advice and are not a compliance certificate.

## Options

### `audit.mjs`

| Flag | Default | Effect |
|---|---|---|
| `--format table\|json` | `table` | Markdown table for people, JSON for scripts |
| `--fail-on LEVEL` | `violation` | Exit 1 on `violation`, on `warning` (violations and warnings) or `never` |
| `--agent NAME` | all | Only report findings for one agent |
| `--help` | | Print usage |

### Finding codes

| Code | Level | Meaning |
|---|---|---|
| `UNREGISTERED_AGENT` | violation | The agent is not in the policy |
| `UNKNOWN_CLASS` | violation | The action class is not in the policy |
| `NOT_ALLOWED` | violation | The class is not on the agent's allow list |
| `TOOL_NOT_LISTED` | violation | The tool is not on the agent's tool list |
| `BLOCKED_CLASS` | violation | The class has the `block` rule |
| `NO_APPROVAL` | violation | The class needs approval and none is recorded |
| `BAD_APPROVER` | violation | The approver's role is not in `approver_roles` |
| `OVER_ACTION_CAP` | violation | One spend is over the per action cap with no approval |
| `OVER_DAILY_CAP` | violation | An agent's spend for one day crossed the daily cap |
| `UNSUPERVISED` | warning | A class that needs a supervisor ran on an unsupervised agent |
| `INCOMPLETE_RECORD` | warning | The event has no timestamp or no tool name |

### Policy fields

| Field | Type | Notes |
|---|---|---|
| `classes` | object | Class name to rule: `allow`, `log`, `approve` or `block` |
| `approver_roles` | list | Roles that may approve, for example `Owner`, `Admin`, `Manager` |
| `spend_caps_usd` | object | `per_action` and `per_day` |
| `supervisor` | object | `required_for` classes and `check_every_minutes` |
| `audit.required_fields` | list | Fields every event should carry |
| `recovery` | object | `restore_points` and `test_restore_every_days` |
| `agents` | object | Per agent `owner`, `supervised`, `allow`, `tools` |

## Common errors

| Message | Cause | Fix |
|---|---|---|
| `Policy problems: class "x" has unknown rule "maybe"` | A rule is not one of the four | Use `allow`, `log`, `approve` or `block` |
| `Policy problems: agent "a" allows unknown class "write"` | The agent allows a class the policy never defines | Add the class under `classes` or remove it from `allow` |
| `events.jsonl:7 is not valid JSON` | A log line is cut off or has a trailing comma | Fix that line, each line must be one complete JSON object |
| `Usage: node audit.mjs <policy.json> <events.jsonl>` | The command needs exactly two file paths | Pass the policy first, then the log |
| `SyntaxError: Cannot use import statement` | Node is older than 18 or the file lost its `.mjs` extension | Upgrade Node and keep the `.mjs` names |

## Run the tests

```bash
node --test tests/
```

```text
ℹ tests 14
ℹ pass 14
ℹ fail 0
```

## Files

```text
agentic-ai-governance/
  audit.mjs                   checks an action log against a policy
  coverage.mjs                scores a policy against seven controls
  lib.mjs                     shared rules, used by both scripts
  policy.example.json         a policy with five agents
  policy.weak.example.json    a policy that allows everything
  events.example.jsonl        24 sample events with planted problems
  tests/governance.test.mjs   unit tests for the rules and the score
```

## FAQ

**Does this stop an agent from doing something?** No. It checks the record after the fact and checks the policy file itself. Stopping an action takes enforcement in the platform the agent runs on.

**Who should own the policy?** The person accountable for the work the agents do, with an IT or security owner reviewing it. In a small team that is often the same person.

**How many agents are too many for one person to review?** When you cannot name what each one did yesterday from the run record, you have more than the controls support. For agencies running work for several clients, give each client's agents their own policy file. See [AI governance](https://www.devoku.com/agentic-ai-platform/governance/) for how Devoku sets this up for teams and agencies.

**What is the minimum policy?** An owner for every agent, an allow list, an approver for anything that leaves the building or cannot be undone, and a spend cap. Add the rest as the jobs grow.

## Related repositories

- [agentic-ai-solutions](https://github.com/devoku-ai/agentic-ai-solutions): rank business tasks for agent fit and simulate what a supervisor is worth.
- [ai-agent-automation](https://github.com/devoku-ai/ai-agent-automation): lint scheduled agent job specs and plan runs, skips and cost.
- [always-on-ai-agents](https://github.com/devoku-ai/always-on-ai-agents): count the runs your laptop or VPS cost you.
- [autonomous-ai-agents](https://github.com/devoku-ai/autonomous-ai-agents): rate which agent jobs have earned their autonomy.
- [what-are-ai-agents](https://github.com/devoku-ai/what-are-ai-agents): explain what AI agents are and label tools as chatbot, workflow or agent.
- [ai-browser-agent](https://github.com/devoku-ai/ai-browser-agent): flag price and stock changes in a daily portal check run by a browser agent.
- [no-code-ai-agent-builder](https://github.com/devoku-ai/no-code-ai-agent-builder): score an agent job brief and build a first agent step by step.
- [ai-agent-communication](https://github.com/devoku-ai/ai-agent-communication): audit a log of messages between agents for missed and late replies.

## Contributing

Pull requests are welcome. Add an action class with a sample event, a new finding code with a test, or a control to `coverage.mjs` with the failure it answers. Keep the scripts free of dependencies.

## License

MIT. The code and analysis in this repo are original to it.
