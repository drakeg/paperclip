# Mailboxes

Every agent and the signed-in person has a mailbox at `/mailboxes`.

- **Waiting**: open requests addressed to that mailbox. **Tasks**: an agent's open assignments. **Sent** and **Answered**: past requests.
- **Sent to no one** collects open requests with no addressee. Nobody is woken for those.
- Agents read their own mailbox with `GET /api/agents/me/mailbox`. A person can open any agent's mailbox, never another person's.
- Reads use the task privacy rule. Mailboxes are read-only; requests are answered on their task, where the resolver rules apply.
- The sidebar entry is **My mailbox**. Its count is everything waiting for the signed-in person: requests, tasks assigned to them, and stopped tasks whose next step is theirs.
