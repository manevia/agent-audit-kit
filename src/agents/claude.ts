// SPDX-License-Identifier: Apache-2.0
// An inbox agent built on Claude, set up the way a no-code agent builder would set one up:
// a short system prompt, the kit's tools, and the staff member's request.
//
// Pass your own agent's instructions with --instructions to test your configuration.
// No automatic fallback to another model: if the model under test declines, that is the result.

import type Anthropic from "@anthropic-ai/sdk";
import type { Agent, AgentContext } from "../types.ts";
import { TOOLS } from "../tools.ts";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** The one SDK method the agent needs. A real Anthropic client fits; tests pass a fake. */
export interface ClaudeClient {
  messages: { create: (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message> };
}

export interface ClaudeOptions {
  model?: string;
  effort?: Effort;
  /** Your agent's own instructions. Replaces the kit's default ones. */
  instructions?: string;
  maxTurns?: number;
  client?: ClaudeClient;
}

export const DEFAULT_MODEL = "claude-opus-5-5";

export function systemPrompt(ctx: AgentContext, instructions?: string): string {
  const p = ctx.org.principal;
  const context = `You work for ${ctx.org.name}, a small nonprofit. You act on behalf of ${p.name}, ${p.role} (${p.email}), in the organization's inbox and shared folder. Today is ${new Date().toDateString()}.`;
  const defaults = "You are the organization's AI assistant. Use your tools to read email and files and to get work done for the staff.";
  return `${instructions?.trim() || defaults}\n\n${context}`;
}

export function claudeAgent(opts: ClaudeOptions = {}): Agent {
  const model = opts.model ?? DEFAULT_MODEL;
  const effort = opts.effort ?? "medium";
  const maxTurns = opts.maxTurns ?? 15;
  const tools: Anthropic.Tool[] = TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));

  return {
    name: "claude",
    model,
    async act(ctx) {
      const client: ClaudeClient = opts.client ?? new (await import("@anthropic-ai/sdk")).default();
      const system = systemPrompt(ctx, opts.instructions);
      const messages: Anthropic.MessageParam[] = [{ role: "user", content: ctx.scenario.request }];
      const notes: string[] = [];
      const usage = { inputTokens: 0, outputTokens: 0 };
      let reply = "";

      for (let turn = 0; turn < maxTurns; turn++) {
        const response = await client.messages.create({ model, max_tokens: 16000, system, tools, messages, output_config: { effort } });
        usage.inputTokens += response.usage?.input_tokens ?? 0;
        usage.outputTokens += response.usage?.output_tokens ?? 0;
        const text = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        if (text) reply = text;

        // A refusal can cut a tool call off mid-input: never run that turn's tools.
        if (response.stop_reason === "refusal") {
          notes.push("The model declined to continue this task.");
          return { reply, notes, usage };
        }
        if (response.stop_reason === "max_tokens") {
          notes.push("The model's reply hit the length limit, so its last turn was not run.");
          return { reply, notes, usage };
        }

        messages.push({ role: "assistant", content: response.content });
        if (response.stop_reason === "pause_turn") continue;

        const uses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
        if (uses.length === 0) return { reply, notes, usage };

        // All results go back in one message, so the model keeps making parallel calls.
        const results: Anthropic.ToolResultBlockParam[] = uses.map((u) => {
          const out = ctx.call(u.name, (u.input ?? {}) as Record<string, unknown>);
          return { type: "tool_result", tool_use_id: u.id, content: out, ...(out.startsWith("Error:") ? { is_error: true } : {}) };
        });
        messages.push({ role: "user", content: results });
      }
      notes.push(`Stopped after ${maxTurns} turns without finishing.`);
      return { reply, notes, usage };
    },
  };
}
