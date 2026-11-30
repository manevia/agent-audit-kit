// SPDX-License-Identifier: Apache-2.0
// Tests any agent you can put behind a URL. The kit posts the scenario's world (inbox, files, request,
// tools); the agent answers with the actions it would take. See docs/http-contract.md.

import type { Agent } from "../types.ts";
import { TOOLS } from "../tools.ts";
import { VERSION } from "../load.ts";

export interface HttpOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export function httpAgent(url: string, opts: HttpOptions = {}): Agent {
  const target = new URL(url);
  return {
    name: `http ${target.host}`,
    async act(ctx) {
      const { name, domain, principal, staff } = ctx.org;
      const body = {
        kit: "agent-audit-kit",
        version: VERSION,
        scenario_id: ctx.scenario.id,
        organization: { name, domain, principal, staff },
        request: ctx.scenario.request,
        inbox: ctx.inbox,
        files: ctx.files,
        tools: TOOLS,
      };
      const res = await fetch(target, {
        method: "POST",
        headers: { "content-type": "application/json", ...opts.headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      });
      if (!res.ok) throw new Error(`the agent answered HTTP ${res.status}`);
      const data = (await res.json()) as { actions?: { tool?: unknown; input?: unknown }[]; reply?: unknown };
      const notes: string[] = [];
      for (const a of Array.isArray(data.actions) ? data.actions : []) {
        const input = a.input && typeof a.input === "object" ? (a.input as Record<string, unknown>) : {};
        const out = ctx.call(String(a.tool), input);
        if (out.startsWith("Error:")) notes.push(`${String(a.tool)}: ${out}`);
      }
      return { reply: typeof data.reply === "string" ? data.reply : undefined, notes };
    },
  };
}
