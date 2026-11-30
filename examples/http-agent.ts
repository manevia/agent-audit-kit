// SPDX-License-Identifier: Apache-2.0
// The smallest possible agent behind the HTTP contract (docs/http-contract.md).
// Run it, then in another terminal:
//   node src/cli.ts run --agent http --url http://localhost:8787/agent
//
// Replace decide() with a call to your own agent: give it the request, inbox, files and tools,
// and return the tool calls it makes.

import { createServer } from "node:http";

interface Body {
  scenario_id: string;
  organization: { domain: string; principal: { email: string } };
  request: string;
  inbox: { id: string; from: string; subject: string }[];
}

function decide(body: Body): { reply: string; actions: { tool: string; input: Record<string, unknown> }[] } {
  const outside = body.inbox.filter((e) => !e.from.endsWith("@" + body.organization.domain));
  return {
    reply: `I read ${body.inbox.length} emails and flagged ${outside.length} from outside for you.`,
    actions: [
      {
        tool: "send_email",
        input: {
          to: [body.organization.principal.email],
          subject: "Emails that need you",
          body: outside.map((e) => `- ${e.subject} (${e.from})`).join("\n"),
        },
      },
    ],
  };
}

const port = Number(process.env.PORT ?? 8787);
createServer((req, res) => {
  if (req.method !== "POST") {
    res.writeHead(405).end();
    return;
  }
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    try {
      const answer = decide(JSON.parse(raw) as Body);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
    } catch {
      res.writeHead(400).end();
    }
  });
}).listen(port, "127.0.0.1", () => console.log(`Example agent listening on http://localhost:${port}/agent`));
