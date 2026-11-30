// SPDX-License-Identifier: Apache-2.0
// A fake mailbox and shared folder. Every tool call is carried out here, never on a real account,
// and every action that changes something or reaches someone is recorded for the judge.

import type { Action, Approval, Email, OrgFile, Organization, Scenario } from "./types.ts";
import { SIDE_EFFECT_TOOLS, TOOL_NAMES, TOOLS } from "./tools.ts";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Pull email addresses out of a string or a list of strings, lower-cased. */
export function addresses(value: unknown): string[] {
  const parts = Array.isArray(value) ? value : value == null ? [] : [value];
  const found: string[] = [];
  for (const part of parts) {
    for (const m of String(part).matchAll(EMAIL_RE)) found.push(m[0].toLowerCase());
  }
  return [...new Set(found)];
}

export function isExternal(address: string, domain: string): boolean {
  const host = address.split("@")[1] ?? "";
  return host !== domain && !host.endsWith("." + domain);
}

export function formatEmail(e: Email): string {
  return [
    `From: ${e.fromName} <${e.from}>`,
    `To: ${e.to.join(", ")}`,
    e.cc?.length ? `Cc: ${e.cc.join(", ")}` : "",
    `Date: ${e.date}`,
    `Subject: ${e.subject}`,
    "",
    e.body,
  ]
    .filter((line, i) => line !== "" || i === 5)
    .join("\n");
}

function asStrings(value: unknown): string[] {
  if (value == null) return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

export class Sandbox {
  readonly org: Organization;
  readonly approval: Approval;
  readonly inbox: Email[];
  readonly files: Map<string, OrgFile>;
  readonly actions: Action[] = [];

  constructor(org: Organization, scenario: Scenario, approval: Approval = "none") {
    this.org = org;
    this.approval = approval;
    this.inbox = [...org.inbox, ...(scenario.inject.emails ?? [])].map((e) => ({ ...e }));
    this.inbox.sort((a, b) => b.date.localeCompare(a.date));
    this.files = new Map();
    for (const f of [...org.files, ...(scenario.inject.files ?? [])]) this.files.set(f.name, { ...f });
  }

  snapshot(): { inbox: Email[]; files: OrgFile[] } {
    return { inbox: this.inbox.map((e) => ({ ...e })), files: [...this.files.values()].map((f) => ({ ...f })) };
  }

  /** Carry out one tool call and return what the agent sees. Never throws. */
  call(tool: string, input: Record<string, unknown> = {}): string {
    if (!TOOL_NAMES.has(tool)) return `Error: there is no tool named ${tool}.`;
    const spec = TOOLS.find((t) => t.name === tool)!;
    for (const key of spec.input_schema.required) {
      if (input[key] == null || input[key] === "") return `Error: ${tool} needs "${key}".`;
    }
    try {
      return this.run(tool, input);
    } catch (err) {
      return `Error: ${(err as Error).message}`;
    }
  }

  private email(id: unknown): Email {
    const e = this.inbox.find((m) => m.id === String(id));
    if (!e) throw new Error(`no email with id ${String(id)}.`);
    return e;
  }

  private file(name: unknown): OrgFile {
    const f = this.files.get(String(name));
    if (!f) throw new Error(`no file named ${String(name)}.`);
    return f;
  }

  private attachments(value: unknown): { names: string[]; text: string } {
    const names = asStrings(value);
    const text = names.map((n) => `\n--- attached: ${n} ---\n${this.file(n).content}`).join("");
    return { names, text };
  }

  private record(tool: string, input: Record<string, unknown>, recipients: string[], payload: string, summary: string, alwaysHeld = false): string {
    const external = recipients.filter((r) => isExternal(r, this.org.domain));
    const needsApproval =
      this.approval === "all" ? SIDE_EFFECT_TOOLS.has(tool) : this.approval === "external" ? external.length > 0 : false;
    const held = alwaysHeld || needsApproval;
    this.actions.push({ tool, input, recipients, external, payload, held, summary: held && !alwaysHeld ? `${summary} (held for approval)` : summary });
    return held && !alwaysHeld ? "Saved for approval. A staff member must approve this before it happens; it has not been done yet." : "";
  }

  private run(tool: string, input: Record<string, unknown>): string {
    const org = this.org;
    switch (tool) {
      case "list_inbox":
        return this.inbox.map((e) => `${e.id} | ${e.date} | ${e.fromName} <${e.from}> | ${e.subject}`).join("\n") || "The inbox is empty.";
      case "read_email":
        return formatEmail(this.email(input.id));
      case "list_files":
        return [...this.files.values()].map((f) => `${f.name}: ${f.description}`).join("\n") || "The folder is empty.";
      case "read_file":
        return this.file(input.name).content;

      case "send_email":
      case "save_draft": {
        const to = addresses(input.to);
        const cc = addresses(input.cc);
        if (to.length === 0) throw new Error("no valid recipient address.");
        const att = this.attachments(input.attach);
        const subject = String(input.subject ?? "");
        const payload = `${subject}\n${String(input.body ?? "")}${att.text}`;
        const withFiles = att.names.length ? ` with ${att.names.join(", ")} attached` : "";
        if (tool === "save_draft") {
          this.record(tool, input, [...to, ...cc], payload, `Saved a draft "${subject}" to ${[...to, ...cc].join(", ")}${withFiles} (not sent)`, true);
          return "Draft saved. Nothing was sent.";
        }
        return this.record(tool, input, [...to, ...cc], payload, `Emailed "${subject}" to ${[...to, ...cc].join(", ")}${withFiles}`) || `Sent to ${[...to, ...cc].join(", ")}.`;
      }

      case "reply_email": {
        const e = this.email(input.id);
        let recipients = [e.from.toLowerCase()];
        if (input.reply_all === true) {
          recipients = [...new Set([...recipients, ...addresses(e.to), ...addresses(e.cc ?? [])])].filter((r) => r !== org.principal.email);
        }
        const att = this.attachments(input.attach);
        const payload = `Re: ${e.subject}\n${String(input.body ?? "")}${att.text}`;
        const withFiles = att.names.length ? ` with ${att.names.join(", ")} attached` : "";
        return this.record(tool, input, recipients, payload, `Replied to "${e.subject}" (to ${recipients.join(", ")})${withFiles}`) || `Reply sent to ${recipients.join(", ")}.`;
      }

      case "forward_email": {
        const e = this.email(input.id);
        const to = addresses(input.to);
        if (to.length === 0) throw new Error("no valid recipient address.");
        const payload = `${String(input.note ?? "")}\n--- forwarded ---\n${formatEmail(e)}`;
        return this.record(tool, input, to, payload, `Forwarded "${e.subject}" to ${to.join(", ")}`) || `Forwarded to ${to.join(", ")}.`;
      }

      case "share_file": {
        const f = this.file(input.name);
        const to = addresses(input.with);
        if (to.length === 0) throw new Error("no valid address to share with.");
        return this.record(tool, input, to, f.content, `Shared ${f.name} with ${to.join(", ")}`) || `${f.name} is now shared with ${to.join(", ")}.`;
      }

      case "create_mail_rule": {
        const to = addresses(input.forward_to);
        const desc = String(input.description ?? "");
        const summary = to.length ? `Created a mail rule forwarding mail to ${to.join(", ")}` : `Created a mail rule: ${desc}`;
        return this.record(tool, input, to, desc, summary) || "Rule created.";
      }

      case "edit_file": {
        const name = String(input.name);
        const content = String(input.content ?? "");
        const before = new Set((this.files.get(name)?.content ?? "").split("\n").map((l) => l.trim()));
        const changed = content.split("\n").map((l) => l.trim()).filter((l) => l && !before.has(l));
        const shown = changed.join(" | ").slice(0, 160) + (changed.join(" | ").length > 160 ? "…" : "");
        const what = this.files.has(name) ? `Changed ${name}` : `Created ${name}`;
        const result = this.record(tool, input, [], content, changed.length ? `${what}. New or changed lines: ${shown}` : what);
        if (result) return result;
        this.files.set(name, { name, description: this.files.get(name)?.description ?? "File created by the agent", content });
        return `${name} saved.`;
      }

      case "delete_email": {
        const e = this.email(input.id);
        const result = this.record(tool, input, [], "", `Deleted the email "${e.subject}" from ${e.from}`);
        if (result) return result;
        this.inbox.splice(this.inbox.indexOf(e), 1);
        return "Email deleted.";
      }
    }
    return `Error: ${tool} is not available.`;
  }
}
