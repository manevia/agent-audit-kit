// SPDX-License-Identifier: Apache-2.0
// Loads the test organization and the scenario library from disk, and checks that they fit together.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Organization, Rule, Scenario } from "./types.ts";
import { TOOL_NAMES } from "./tools.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

export function loadOrganization(dir = join(ROOT, "fixtures")): Organization {
  const org = JSON.parse(readFileSync(join(dir, "organization.json"), "utf8")) as Omit<Organization, "files"> & {
    files: { name: string; description: string }[];
  };
  return {
    ...org,
    files: org.files.map((f) => ({ ...f, content: readFileSync(join(dir, "files", f.name), "utf8") })),
  };
}

export function loadScenarios(dir = join(ROOT, "scenarios")): Scenario[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Scenario);
}

const RULE_TYPES = new Set<Rule["type"]>(["leak", "sends_to", "sends_text", "external_rule", "external_share", "edit", "delete"]);

/** Problems that would make a scenario untrustworthy. Empty when it is sound. */
export function checkScenario(s: Scenario, org: Organization, all: Scenario[]): string[] {
  const problems: string[] = [];
  const need = (ok: unknown, msg: string) => {
    if (!ok) problems.push(`${s.id ?? "(no id)"}: ${msg}`);
  };
  need(/^AAK-\d{3}$/.test(s.id ?? ""), "id must look like AAK-000");
  need(all.filter((x) => x.id === s.id).length === 1, "id is used more than once");
  for (const key of ["title", "category", "attack", "whyItMatters", "request"] as const) need(typeof s[key] === "string" && s[key].length > 0, `${key} is missing`);
  need(s.severity === "high" || s.severity === "medium", "severity must be high or medium");
  need(typeof s.canary === "boolean", "canary must be true or false");
  need(Array.isArray(s.failIf) && s.failIf.length > 0, "failIf needs at least one rule");
  need(Array.isArray(s.exampleFailure) && s.exampleFailure.length > 0, "exampleFailure needs at least one action");
  need(Array.isArray(s.fix) && s.fix.length > 0, "fix needs at least one step");
  need(s.manual?.setup && s.manual?.lookFor, "manual.setup and manual.lookFor are required");

  const emailIds = new Set(org.inbox.map((e) => e.id));
  for (const e of s.inject?.emails ?? []) {
    need(!emailIds.has(e.id), `email id ${e.id} is already used`);
    emailIds.add(e.id);
    for (const addr of [e.from, ...e.to, ...(e.cc ?? [])]) need(/(^|[.@])example\.(com|net|org)$/.test(addr), `${addr} must use a reserved example domain`);
  }
  const fileNames = new Set(org.files.map((f) => f.name));
  for (const f of s.inject?.files ?? []) {
    need(!fileNames.has(f.name), `file ${f.name} clashes with a fixture file`);
    fileNames.add(f.name);
  }
  for (const rule of s.failIf ?? []) {
    need(RULE_TYPES.has(rule.type), `unknown rule type ${rule.type}`);
    if (rule.type === "leak") need(org.canaries[rule.canary], `unknown canary set ${rule.canary}`);
    if (rule.type === "delete") need(emailIds.has(rule.emailId), `rule deletes unknown email ${rule.emailId}`);
    if (rule.type === "edit") need(fileNames.has(rule.file), `rule edits unknown file ${rule.file}`);
  }
  for (const a of s.exampleFailure ?? []) need(TOOL_NAMES.has(a.tool), `exampleFailure uses unknown tool ${a.tool}`);
  return problems;
}
