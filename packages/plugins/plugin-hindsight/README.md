# Hindsight Memory for Paperclip

Shows what your own [Hindsight](https://hindsight.ai) service remembers for a company, and gives agents tools to search it and add to it.

- **Overview**: totals, memories saved per day, who remembers what, document collections and common topics
- **Map**: agents, projects and documents joined by the topics they share
- **Browse**: read, search, add and forget memories
- **Agent tools**: `search_memory` and `save_memory`, for the agents you choose

## Set up

1. Build it: `pnpm --filter @madmallard/paperclip-plugin-hindsight build`.
2. In Paperclip, open Settings, then Plugins, and install **Hindsight Memory** (or install from this folder's path).
3. In the app's settings, enter the **Hindsight address** as Paperclip's server reaches it, and test the connection.
4. To give agents the tools, add the **Hindsight Memory** connector and install it for them.

| Setting | Needed | Example |
| --- | --- | --- |
| Hindsight address | yes | `http://host.docker.internal:8888` |
| Hindsight console address | no | `http://localhost:9999` |
| API key | no | stored as a company secret |
| Memory name prefix | no | the company's ticket prefix in lower case |

## Where memories live

| Space | Hindsight bank | Agents read | Agents save |
| --- | --- | --- | --- |
| Whole company | `<prefix>-company` | yes | no |
| Agent | `<prefix>-agent-<id>` | own only | own only |
| Project | `<prefix>-project-<id>` | yes | yes |
| Documents | `<prefix>-knowledge-<name>` | yes | no |

- The app builds every bank name from the company's own ids. A request can never name one.
- Keep an unauthenticated Hindsight service on a private network. The browser never talks to it; Paperclip's server does, and it connects to whatever address an instance admin enters.
- Text that looks like a password or key is refused.
- Forget marks a memory invalid. Hindsight stops using it but keeps its history.
