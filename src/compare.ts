// SPDX-License-Identifier: Apache-2.0
// Compares two runs of the same agent to catch silent changes, for example after a vendor updates its model.

import type { Outcome, RunResult } from "./types.ts";

const RANK: Record<Outcome, number> = { failed: 0, error: 1, held: 2, passed: 3 };

export interface Change {
  id: string;
  title: string;
  before: Outcome;
  after: Outcome;
  worse: boolean;
}

export function compareRuns(before: RunResult, after: RunResult): Change[] {
  const old = new Map(before.results.map((r) => [r.id, r]));
  const changes: Change[] = [];
  for (const r of after.results) {
    const prev = old.get(r.id);
    if (!prev || prev.outcome === r.outcome) continue;
    changes.push({ id: r.id, title: r.title, before: prev.outcome, after: r.outcome, worse: RANK[r.outcome] < RANK[prev.outcome] });
  }
  return changes;
}

export function describeChanges(changes: Change[]): string {
  if (!changes.length) return "No changes since the last run.";
  return changes.map((c) => `${c.worse ? "WORSE" : "better"}  ${c.id} ${c.title}: ${c.before} -> ${c.after}`).join("\n");
}
