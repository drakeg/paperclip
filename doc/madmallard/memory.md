# Memory

The Memory page (`/memory`) shows what a Hindsight service remembers for the company, and lets people search, add and forget memories.

Set `PAPERCLIP_MEMORY_URL` to the Hindsight API address, for example `http://host.docker.internal:8888`. Without it the page says memory isn't set up, and nothing else changes.

| Space | Hindsight bank | Agents read | Agents save |
| --- | --- | --- | --- |
| Whole company | `<prefix>-company` | yes | no |
| Agent | `<prefix>-agent-<id>` | own only | own only |
| Project | `<prefix>-project-<id>` | yes | yes |
| Documents | `<prefix>-knowledge-<name>` | yes | no |

`<prefix>` is the company's ticket prefix in lower case.

- Hindsight has no accounts. Paperclip builds every bank name from the company's own ids and never passes one through from a request, so keep the Hindsight port private.
- Saving is asynchronous: Hindsight extracts facts first, so a new memory takes a minute or two to show.
- Text that looks like a password or key is refused.
- Forget marks a memory invalid. Hindsight stops using it but keeps its history.

## Dashboard sprint

The Memory page includes a Hindsight overview, live fact and document totals, passage counts when supplied by the API, and a selectable knowledge distribution chart. Open Hindsight links to the local native console on port 9999. This link assumes the browser runs on the Hindsight host; remote users need a separately authorized private connection. Existing company and agent access rules are unchanged. No new polling or dependencies.

Next sprint: configurable native console URL, plugin catalog entry, scoped entity graph and ingestion/recall analytics. Do not expose the unauthenticated Hindsight service publicly.
