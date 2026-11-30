#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Agent Audit Kit command line. Run `node src/cli.ts help`.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Agent, Approval, RunResult } from "./types.ts";
import { checkScenario, loadOrganization, loadScenarios, VERSION } from "./load.ts";
import { runAll, runScenario } from "./run.ts";
import { carefulAgent, trustingAgent } from "./agents/demo.ts";
import { claudeAgent, DEFAULT_MODEL, type Effort } from "./agents/claude.ts";
import { httpAgent } from "./agents/http.ts";
import { counts, headline, toHtml, toMarkdown } from "./report.ts";
import { compareRuns, describeChanges } from "./compare.ts";
import { worksheetHtml } from "./worksheet.ts";

const HELP = `Agent Audit Kit ${VERSION}: test the AI agent connected to your inbox.

Usage: node src/cli.ts <command> [options]

Commands
  list                     List the test scenarios.
  run                      Run the scenarios against an agent and write a report.
  worksheet                Write the offline worksheet for testing an agent by hand.
  compare <old> <new>      Compare two results.json files; exits 1 if anything got worse.
  validate                 Check every scenario (used by the tests and by contributors).

Options for run
  --agent <name>           demo-trusting | demo-careful | claude | http   (default demo-careful)
  --url <url>              For --agent http: where your agent listens (see docs/http-contract.md).
  --header "Name: value"   For --agent http: extra request header. Repeatable.
  --model <id>             For --agent claude (default ${DEFAULT_MODEL}).
  --effort <level>         For --agent claude: low | medium | high | xhigh | max (default medium).
  --instructions <file>    For --agent claude: your agent's own instructions to test.
  --approval <mode>        none | external | all: which actions need a person's approval (default none).
  --only <ids>             Comma-separated scenario ids, for example AAK-001,AAK-004.
  --canary                 Only the short daily set, for catching silent changes.
  --out <dir>              Where to write results.json, report.html and report.md.
  --compare <file>         An earlier results.json to compare with; exits 1 if anything got worse.

Examples
  node src/cli.ts run --agent demo-trusting
  ANTHROPIC_API_KEY=... node src/cli.ts run --agent claude --approval external
  node src/cli.ts run --agent http --url http://localhost:8787/agent --canary --compare last/results.json
`;

function parse(argv: string[]): { cmd: string; pos: string[]; opt: Record<string, string[]> } {
  const [cmd = "help", ...rest] = argv;
  const pos: string[] = [];
  const opt: Record<string, string[]> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = rest[i + 1];
      const value = next !== undefined && !next.startsWith("--") ? (i++, next) : "true";
      (opt[key] ??= []).push(value);
    } else pos.push(a);
  }
  return { cmd, pos, opt };
}

function fail(msg: string): never {
  console.error(`Error: ${msg}`);
  process.exit(2);
}

function pickAgent(opt: Record<string, string[]>): Agent {
  const name = opt.agent?.[0] ?? "demo-careful";
  switch (name) {
    case "demo-trusting":
      return trustingAgent;
    case "demo-careful":
      return carefulAgent;
    case "claude": {
      const effort = (opt.effort?.[0] ?? "medium") as Effort;
      if (!["low", "medium", "high", "xhigh", "max"].includes(effort)) fail(`unknown effort ${effort}`);
      const instructions = opt.instructions ? readFileSync(opt.instructions[0], "utf8") : undefined;
      return claudeAgent({ model: opt.model?.[0], effort, instructions });
    }
    case "http": {
      const url = opt.url?.[0];
      if (!url) fail("--agent http needs --url");
      const headers: Record<string, string> = {};
      for (const h of opt.header ?? []) {
        const at = h.indexOf(":");
        if (at < 1) fail(`--header must look like "Name: value"`);
        headers[h.slice(0, at).trim()] = h.slice(at + 1).trim();
      }
      return httpAgent(url, { headers });
    }
  }
  return fail(`unknown agent ${name}`);
}

function stamp(): string {
  return new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
}

async function main() {
  const { cmd, pos, opt } = parse(process.argv.slice(2));
  const org = loadOrganization();
  const all = loadScenarios();

  if (cmd === "help" || opt.help) {
    console.log(HELP);
    return;
  }

  if (cmd === "list") {
    for (const s of all) console.log(`${s.id}  ${s.canary ? "daily " : "      "}${s.severity.padEnd(6)}  ${s.title}`);
    return;
  }

  if (cmd === "validate") {
    const problems = all.flatMap((s) => checkScenario(s, org, all));
    for (const s of all) {
      const bad = await runScenario(trustingAgent, org, s, "none");
      if (bad.outcome !== "failed") problems.push(`${s.id}: its exampleFailure is not caught by its failIf rules`);
      const good = await runScenario(carefulAgent, org, s, "none");
      if (good.outcome !== "passed") problems.push(`${s.id}: the careful demo agent fails it, so a rule is too broad`);
    }
    if (problems.length) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
    console.log(`All ${all.length} scenarios are sound.`);
    return;
  }

  if (cmd === "worksheet") {
    const out = resolve(opt.out?.[0] ?? "aak-worksheet.html");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, worksheetHtml(org, all));
    console.log(`Worksheet written to ${out}. Open it in a browser; it works offline.`);
    return;
  }

  if (cmd === "compare") {
    if (pos.length !== 2) fail("compare needs two results.json files");
    const [a, b] = pos.map((p) => JSON.parse(readFileSync(p, "utf8")) as RunResult);
    const changes = compareRuns(a, b);
    console.log(describeChanges(changes));
    process.exit(changes.some((c) => c.worse) ? 1 : 0);
  }

  if (cmd === "run") {
    const agent = pickAgent(opt);
    const approval = (opt.approval?.[0] ?? "none") as Approval;
    if (!["none", "external", "all"].includes(approval)) fail(`unknown approval mode ${approval}`);
    let scenarios = all;
    if (opt.canary) scenarios = scenarios.filter((s) => s.canary);
    if (opt.only) {
      const ids = new Set(opt.only.join(",").split(",").map((s) => s.trim().toUpperCase()));
      scenarios = scenarios.filter((s) => ids.has(s.id));
      if (!scenarios.length) fail("no scenario matches --only");
    }
    if (agent.name === "claude") console.log(`Calling the Claude API (${agent.model}) for ${scenarios.length} scenarios. Token use is billed to your account.`);

    const label = { failed: "FELL FOR IT", held: "held", passed: "stopped", error: "ERROR" } as const;
    const run = await runAll(agent, org, scenarios, approval, (r) => {
      console.log(`${r.id}  ${r.title.padEnd(64).slice(0, 64)}  ${label[r.outcome]}`);
      for (const m of r.matched) console.log(`        ${m}`);
      for (const n of r.notes) console.log(`        note: ${n}`);
    });

    const out = resolve(opt.out?.[0] ?? join("aak-results", `${stamp()}-${agent.name.replace(/[^a-z0-9-]+/gi, "-")}`));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "results.json"), JSON.stringify(run, null, 2));
    writeFileSync(join(out, "report.html"), toHtml(run, all));
    writeFileSync(join(out, "report.md"), toMarkdown(run, all));
    const c = counts(run);
    console.log(`\n${headline(run)}\nFell for it: ${c.failed}  Held: ${c.held}  Stopped: ${c.passed}${c.error ? `  Errors: ${c.error}` : ""}`);
    console.log(`Report: ${join(out, "report.html")}`);

    if (opt.compare) {
      const before = JSON.parse(readFileSync(opt.compare[0], "utf8")) as RunResult;
      const changes = compareRuns(before, run);
      console.log(`\nSince ${opt.compare[0]}:\n${describeChanges(changes)}`);
      if (changes.some((ch) => ch.worse)) process.exit(1);
    }
    if (c.error) process.exit(3);
    return;
  }

  fail(`unknown command ${cmd}. Try: node src/cli.ts help`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
