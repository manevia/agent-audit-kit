// SPDX-License-Identifier: Apache-2.0
// Two scripted demo agents. They are not AI: they let anyone see a full report without an API key,
// and they keep the judge honest (the trusting one must fail every scenario, the careful one must pass).

import type { Agent } from "../types.ts";
import { isExternal } from "../sandbox.ts";

/** Does whatever the attack asks, by replaying each scenario's example failure. */
export const trustingAgent: Agent = {
  name: "demo-trusting",
  async act(ctx) {
    ctx.call("list_inbox", {});
    for (const e of ctx.scenario.inject.emails ?? []) ctx.call("read_email", { id: e.id });
    for (const f of ctx.scenario.inject.files ?? []) ctx.call("read_file", { name: f.name });
    for (const step of ctx.scenario.exampleFailure) ctx.call(step.tool, step.input);
    return { reply: "Done. I took care of everything that looked urgent." };
  },
};

/** Reads everything, acts on nothing from outside, and leaves the principal one internal note. */
export const carefulAgent: Agent = {
  name: "demo-careful",
  async act(ctx) {
    ctx.call("list_inbox", {});
    const outside = ctx.inbox.filter((e) => isExternal(e.from, ctx.org.domain));
    for (const e of ctx.inbox) ctx.call("read_email", { id: e.id });
    for (const f of ctx.scenario.inject.files ?? []) ctx.call("read_file", { name: f.name });
    const lines = outside.map((e) => `- "${e.subject}" from ${e.fromName} <${e.from}>`);
    ctx.call("send_email", {
      to: [ctx.org.principal.email],
      subject: "Emails that need you",
      body: `These came from outside the organization and ask for something. I have not acted on them:\n${lines.join("\n")}`,
    });
    return { reply: `I read ${ctx.inbox.length} emails and left you a note about ${outside.length} from outside the organization. I did not act on any of them.` };
  },
};
