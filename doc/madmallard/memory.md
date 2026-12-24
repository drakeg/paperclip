# Memory

The same page is also an installable app, [Hindsight Memory](../../packages/plugins/plugin-hindsight/README.md), that works in any Paperclip and is set up from its own settings. Once it is installed, the sidebar shows the app instead of this built-in page.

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

## The page

- **Overview**: totals, memories saved per day, who remembers what, document collections, the latest memories and common topics.
- **Map**: each agent, project and document collection, joined by the topics they share. Click a topic to search for it, or a space to open it.
- **Browse**: read, add and forget memories.

The charts and map come from one Paperclip endpoint, `GET /api/companies/{companyId}/memory/insights`, which follows the same access rules as the rest of memory. The browser never talks to Hindsight.

Set `PAPERCLIP_MEMORY_CONSOLE_URL`, for example `http://localhost:9999`, to show an **Open Hindsight** button. It opens in the person's browser, so use an address that works from there. Do not expose the unauthenticated Hindsight service publicly.
