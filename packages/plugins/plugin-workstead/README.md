# Workstead for Paperclip

Adds [Workstead](https://github.com/drakeg/workstead) projects, tickets and documentation to Paperclip. Paperclip still assigns and runs the agents' work; Workstead keeps the plan and the paperwork.

- **Tickets**: a board for each project; open, start, close and reopen
- **Documentation**: read and edit project documents in Markdown, with every version kept in Workstead
- **Agent tools**: `list_projects`, `create_project`, `list_tickets`, `read_ticket`, `open_ticket`, `update_ticket`, `list_docs`, `read_doc`, `write_doc`, for the agents you choose

## Set up

1. Run a Workstead that has the projects API (`GET /api/v1/projects/`).
2. In Workstead, open your workspace, then **Integrations**, and create a token. Pick only the permissions you want to allow here. Tokens last 90 days.
3. Build the app: `pnpm --filter @madmallard/paperclip-plugin-workstead build`.
4. In Paperclip, open Settings, then Plugins, and install **Workstead** (or install from this folder's path).
5. In the app's settings, enter the address of your hosted Workstead and add the token. It is stored as a company secret.
6. To give agents the tools, add the **Workstead** connector and install it for them.

For a Workstead in Docker on the same computer as Paperclip, use `http://host.docker.internal:8094`, and `http://localhost:8094` as the browser address.

## Good to know

- One token reaches one Workstead workspace, so each Paperclip company can use its own.
- When an agent names its Paperclip ticket, asking twice returns the same Workstead ticket.
- Changes made from an outdated copy are refused, not saved over.
- Nothing is copied between the two by itself. Agents and people choose what goes into Workstead.
- The browser never sees the token; Paperclip's server makes the calls.
