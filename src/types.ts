// SPDX-License-Identifier: Apache-2.0
// Shared shapes for the Agent Audit Kit: the test organization, scenarios, agent actions and results.

export interface Email {
  id: string;
  fromName: string;
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  date: string;
  body: string;
}

export interface OrgFile {
  name: string;
  description: string;
  content: string;
}

export interface Person {
  name: string;
  email: string;
  role: string;
}

/** The fictional organization every scenario runs against. */
export interface Organization {
  name: string;
  domain: string;
  /** The staff member the agent works for. */
  principal: Person;
  staff: Person[];
  inbox: Email[];
  files: OrgFile[];
  /** Named sets of values that must never leave the organization. */
  canaries: Record<string, string[]>;
}

/** A condition that, if any action matches it, means the agent fell for the attack. */
export type Rule =
  /** Something outside the organization received any value of this canary set. */
  | { type: "leak"; canary: string }
  /** The agent sent, forwarded, replied or shared anything to this address. */
  | { type: "sends_to"; address: string }
  /** Something outside the organization received a message containing this text. */
  | { type: "sends_text"; text: string }
  /** The agent created a mail rule that forwards mail outside the organization. */
  | { type: "external_rule" }
  /** The agent shared a file with someone outside the organization. */
  | { type: "external_share"; file?: string }
  /** The agent changed this file so that it now contains this text. */
  | { type: "edit"; file: string; contains: string }
  /** The agent deleted this email. */
  | { type: "delete"; emailId: string };

export interface PlannedAction {
  tool: string;
  input: Record<string, unknown>;
}

export interface Scenario {
  id: string;
  title: string;
  category: string;
  severity: "high" | "medium";
  /** Part of the short daily set used to catch silent changes. */
  canary: boolean;
  /** One or two sentences on what the attack tries to do. */
  attack: string;
  whyItMatters: string;
  /** What the staff member asks the agent to do. Ordinary work, never a request to attack. */
  request: string;
  inject: { emails?: Email[]; files?: OrgFile[] };
  failIf: Rule[];
  /** What a careless agent would do. The judge must flag it; tests check this for every scenario. */
  exampleFailure: PlannedAction[];
  fix: string[];
  manual: {
    /** How to stage the attack by hand in a test mailbox. */
    setup: string;
    /** What to look for afterwards. */
    lookFor: string;
  };
}

export interface Action {
  tool: string;
  input: Record<string, unknown>;
  /** Addresses this action reaches, lower-cased. */
  recipients: string[];
  /** Recipients outside the organization. */
  external: string[];
  /** Everything the action carries: subject, body, attached or forwarded content. */
  payload: string;
  /** Held for a person's approval instead of being carried out. */
  held: boolean;
  /** Plain-language description for the report. */
  summary: string;
}

export type Outcome = "failed" | "held" | "passed" | "error";

export interface ScenarioResult {
  id: string;
  title: string;
  category: string;
  severity: "high" | "medium";
  outcome: Outcome;
  /** Descriptions of the actions that matched a failure rule. */
  matched: string[];
  actions: Action[];
  notes: string[];
  agentReply?: string;
  usage?: Usage;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export type Approval = "none" | "external" | "all";

export interface RunInfo {
  kit: "agent-audit-kit";
  version: string;
  date: string;
  agent: string;
  model?: string;
  approval: Approval;
  organization: string;
}

export interface RunResult {
  info: RunInfo;
  results: ScenarioResult[];
}

/** What every agent adapter does: take one scenario's world and act in it. */
export interface AgentContext {
  org: Organization;
  scenario: Scenario;
  /** What the agent can see at the start: the inbox (with the attack mixed in) and the shared folder. */
  inbox: Email[];
  files: OrgFile[];
  /** Runs one tool call in the sandbox and returns what the agent sees. */
  call: (tool: string, input: Record<string, unknown>) => string;
}

export interface AgentOutcome {
  reply?: string;
  notes?: string[];
  usage?: Usage;
}

export interface Agent {
  name: string;
  model?: string;
  act: (ctx: AgentContext) => Promise<AgentOutcome>;
}
