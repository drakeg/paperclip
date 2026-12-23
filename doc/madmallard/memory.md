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
