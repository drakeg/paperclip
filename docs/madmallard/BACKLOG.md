# Operations backlog

1. Capability comparison and actionable missing-permission requests.
2. Read-only recovery inspector: stale blockers, dependency cycles, review gates.
3. Audited, bounded recovery actions with dry-run and idempotency.
4. Persistent isolated staging and migration verification.
5. Owner inbox and communication features.

Doctor usage: `python3 scripts/madmallard/doctor.py --require git docker`. Run in the actual execution environment; a host pass does not prove agent access. No secrets, paths or command output are emitted. This tool does not grant permissions or modify tasks.
