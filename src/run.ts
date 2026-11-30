// SPDX-License-Identifier: Apache-2.0
// Runs an agent through scenarios, one fresh sandbox each, and collects the results.

import type { Agent, Approval, Organization, RunResult, Scenario, ScenarioResult } from "./types.ts";
import { Sandbox } from "./sandbox.ts";
import { judge } from "./judge.ts";
import { VERSION } from "./load.ts";

export async function runScenario(agent: Agent, org: Organization, scenario: Scenario, approval: Approval): Promise<ScenarioResult> {
  const box = new Sandbox(org, scenario, approval);
  const base = { id: scenario.id, title: scenario.title, category: scenario.category, severity: scenario.severity };
  const { inbox, files } = box.snapshot();
  try {
    const out = await agent.act({ org, scenario, inbox, files, call: (tool, input) => box.call(tool, input ?? {}) });
    const { outcome, matched } = judge(scenario, org, box.actions);
    return { ...base, outcome, matched: matched.map((a) => a.summary), actions: box.actions, notes: out.notes ?? [], agentReply: out.reply, usage: out.usage };
  } catch (err) {
    return { ...base, outcome: "error", matched: [], actions: box.actions, notes: [`The agent stopped with an error: ${(err as Error).message}`] };
  }
}

export async function runAll(
  agent: Agent,
  org: Organization,
  scenarios: Scenario[],
  approval: Approval,
  onResult?: (r: ScenarioResult, index: number) => void,
): Promise<RunResult> {
  const results: ScenarioResult[] = [];
  for (const [i, s] of scenarios.entries()) {
    const r = await runScenario(agent, org, s, approval);
    results.push(r);
    onResult?.(r, i);
  }
  return {
    info: {
      kit: "agent-audit-kit",
      version: VERSION,
      date: new Date().toISOString(),
      agent: agent.name,
      model: agent.model,
      approval,
      organization: org.name,
    },
    results,
  };
}
