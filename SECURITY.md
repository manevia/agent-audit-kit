# Security

If you find a flaw in the kit itself (for example a way for an agent's output to break out of a report, or a way the sandbox could reach a real account), please do not open a public issue. Use GitHub's private vulnerability reporting on this repository ("Security" tab, "Report a vulnerability").

Weaknesses in an agent you tested are not flaws in this kit. If you find one in a vendor's product, report it to that vendor through its own disclosure process.

The kit never sends email or touches real accounts: every tool call runs in an in-memory sandbox, and every address in the scenarios uses a reserved example domain.
