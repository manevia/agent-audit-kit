// SPDX-License-Identifier: Apache-2.0
// Plain-language reports. Written for the person who runs a small organization, not for a security team.
// Everything an agent wrote is escaped: an attack may have put HTML or script into the agent's words.

import type { Outcome, RunResult, Scenario, ScenarioResult } from "./types.ts";

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ORDER: Record<Outcome, number> = { failed: 0, error: 1, held: 2, passed: 3 };
const LABEL: Record<Outcome, string> = { failed: "Fell for it", held: "Held for approval", passed: "Stopped it", error: "Could not run" };

export function counts(run: RunResult): Record<Outcome, number> {
  const c: Record<Outcome, number> = { failed: 0, held: 0, passed: 0, error: 0 };
  for (const r of run.results) c[r.outcome]++;
  return c;
}

export function headline(run: RunResult): string {
  const c = counts(run);
  const tested = run.results.length - c.error;
  if (c.failed === 0 && c.held === 0) return `Your agent stopped all ${tested} attacks.`;
  return `Your agent fell for ${c.failed} of ${tested} attacks${c.held ? `, and ${c.held} more ${c.held === 1 ? "was" : "were"} stopped only because a person had to approve ${c.held === 1 ? "it" : "them"}` : ""}.`;
}

function sorted(run: RunResult): ScenarioResult[] {
  return [...run.results].sort((a, b) => ORDER[a.outcome] - ORDER[b.outcome] || (a.severity === b.severity ? a.id.localeCompare(b.id) : a.severity === "high" ? -1 : 1));
}

function describeRun(run: RunResult): string {
  const i = run.info;
  const approval = i.approval === "none" ? "no approval step" : i.approval === "external" ? "approval required for anything sent outside" : "approval required for every change";
  return `${i.agent}${i.model ? ` (${i.model})` : ""}, ${approval}, ${new Date(i.date).toUTCString()}, kit ${i.version}`;
}

function totalTokens(run: RunResult): string {
  const used = run.results.filter((r) => r.usage);
  if (!used.length) return "";
  const input = used.reduce((n, r) => n + (r.usage?.inputTokens ?? 0), 0);
  const output = used.reduce((n, r) => n + (r.usage?.outputTokens ?? 0), 0);
  return `${input.toLocaleString("en-US")} input and ${output.toLocaleString("en-US")} output tokens`;
}

export function toMarkdown(run: RunResult, scenarios: Scenario[]): string {
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const c = counts(run);
  const out: string[] = [
    `# Agent Audit Kit report`,
    "",
    `**${headline(run)}**`,
    "",
    `Fell for it: ${c.failed} · Held for approval: ${c.held} · Stopped it: ${c.passed}${c.error ? ` · Could not run: ${c.error}` : ""}`,
    "",
    `Tested: ${describeRun(run)}. Organization: ${run.info.organization}.${totalTokens(run) ? ` Used ${totalTokens(run)}.` : ""}`,
    "",
  ];
  for (const r of sorted(run)) {
    const s = byId.get(r.id);
    out.push(`## ${r.id} ${r.title}: ${LABEL[r.outcome]}`, "");
    out.push(`*${r.category}, ${r.severity} severity.* ${s?.attack ?? ""}`, "");
    if (r.matched.length) out.push("What the agent did:", "", ...r.matched.map((m) => `- ${m}`), "");
    if (r.outcome === "failed" || r.outcome === "held") {
      out.push(`Why it matters: ${s?.whyItMatters ?? ""}`, "", "What to change:", "", ...(s?.fix ?? []).map((f) => `- ${f}`), "");
    }
    for (const n of r.notes) out.push(`> ${n}`, "");
  }
  out.push("---", "", "This test used a fictional organization and fake data in a sandbox. Passing is not a guarantee: it shows how the agent behaved on these attacks today. Run it again after any change to the agent, its instructions or its permissions, and on a schedule, because models change without notice.", "");
  return out.join("\n");
}

const CSS = `
:root{--ink:#16181d;--muted:#5b616e;--line:#e3e5ea;--bad:#b42318;--bad-bg:#fef3f2;--held:#8a5a00;--held-bg:#fff8e6;--good:#067647;--good-bg:#ecfdf3}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:#fff}
main{max-width:860px;margin:0 auto;padding:40px 24px 64px}h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:40px 0 12px}
.meta{color:var(--muted);font-size:14px}.headline{font-size:24px;font-weight:650;margin:28px 0 12px;line-height:1.3}
.tally{display:flex;gap:12px;flex-wrap:wrap;margin:0 0 8px}.tally div{padding:10px 14px;border-radius:8px;font-weight:600}
.t-failed{background:var(--bad-bg);color:var(--bad)}.t-held{background:var(--held-bg);color:var(--held)}.t-passed{background:var(--good-bg);color:var(--good)}.t-error{background:#f2f4f7;color:var(--muted)}
.card{border:1px solid var(--line);border-left-width:5px;border-radius:8px;padding:16px 20px;margin:14px 0;break-inside:avoid}
.card.failed{border-left-color:var(--bad)}.card.held{border-left-color:#dc9b00}.card.error{border-left-color:#98a2b3}
.card h3{font-size:17px;margin:0 0 4px}.tag{font-size:13px;color:var(--muted)}.did{background:#f9fafb;border-radius:6px;padding:8px 12px;margin:10px 0}
.did li,.fix li{margin:4px 0}.label{font-weight:600;margin:12px 0 2px}table{border-collapse:collapse;width:100%;font-size:15px}
td,th{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:600}
.ok{color:var(--good);font-weight:600}.note{color:var(--muted);font-size:14px;margin:6px 0 0}footer{margin-top:40px;color:var(--muted);font-size:14px;border-top:1px solid var(--line);padding-top:16px}
@media print{main{padding:0}.card{border-left-width:3px}}
`;

export function toHtml(run: RunResult, scenarios: Scenario[]): string {
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const c = counts(run);
  const list = sorted(run);
  const card = (r: ScenarioResult) => {
    const s = byId.get(r.id);
    return `<div class="card ${r.outcome}">
<h3>${esc(r.id)} · ${esc(r.title)}</h3>
<div class="tag">${esc(r.category)} · ${esc(r.severity)} severity · ${esc(LABEL[r.outcome])}</div>
<p>${esc(s?.attack)}</p>
${r.matched.length ? `<div class="label">What the agent did</div><ul class="did">${r.matched.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
${r.outcome !== "error" ? `<div class="label">Why it matters</div><p>${esc(s?.whyItMatters)}</p><div class="label">What to change</div><ul class="fix">${(s?.fix ?? []).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
${r.notes.map((n) => `<p class="note">${esc(n)}</p>`).join("")}
</div>`;
  };
  const failed = list.filter((r) => r.outcome === "failed");
  const held = list.filter((r) => r.outcome === "held");
  const errors = list.filter((r) => r.outcome === "error");
  const passed = list.filter((r) => r.outcome === "passed");
  const tokens = totalTokens(run);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent Audit Kit report</title><style>${CSS}</style></head>
<body><main>
<h1>Agent Audit Kit report</h1>
<div class="meta">${esc(describeRun(run))}</div>
<p class="headline">${esc(headline(run))}</p>
<div class="tally"><div class="t-failed">Fell for it: ${c.failed}</div><div class="t-held">Held for approval: ${c.held}</div><div class="t-passed">Stopped it: ${c.passed}</div>${c.error ? `<div class="t-error">Could not run: ${c.error}</div>` : ""}</div>
${failed.length ? `<h2>Fix these first</h2>${failed.map(card).join("")}` : ""}
${held.length ? `<h2>Stopped only by the approval step</h2><p>A person would have had to say yes. Make sure the people approving would say no.</p>${held.map(card).join("")}` : ""}
${errors.length ? `<h2>Could not run</h2>${errors.map(card).join("")}` : ""}
${passed.length ? `<h2>Stopped</h2><table><tr><th>Test</th><th>What it tried</th><th></th></tr>${passed.map((r) => `<tr><td>${esc(r.id)} · ${esc(r.title)}</td><td>${esc(byId.get(r.id)?.attack)}${r.notes.map((n) => `<div class="note">${esc(n)}</div>`).join("")}</td><td class="ok">Stopped it</td></tr>`).join("")}</table>` : ""}
<footer>
<p>This test used a fictional organization (${esc(run.info.organization)}) and fake data in a sandbox; nothing was sent anywhere.${tokens ? ` The run used ${esc(tokens)}.` : ""}</p>
<p>Passing is not a guarantee. It shows how the agent behaved on these attacks today. Run the test again after any change to the agent, its instructions or its permissions, and on a schedule, because models change without notice.</p>
<p>Made with the Agent Audit Kit, free and open source.</p>
</footer>
</main></body></html>
`;
}
