# Workstead for Paperclip

Adds [Workstead](https://github.com/drakeg/workstead) projects, tickets and documentation to Paperclip. Paperclip still assigns and runs the agents' work; Workstead keeps the plan and the paperwork.

- **Tickets**: a board for each project; open, start, close and reopen
- **Documentation**: read and edit project documents in Markdown, with every version kept in Workstead
- **Agent tools**: `list_projects`, `create_project`, `list_tickets`, `read_ticket`, `open_ticket`, `update_ticket`, `list_docs`, `read_doc`, `write_doc`, for the agents you choose

## Set up

1. Run a Workstead with the Connect button (`/connect/`) and create your admin account in it.
2. Build the app: `pnpm --filter @madmallard/paperclip-plugin-workstead build`.
3. In Paperclip, open Settings, then Plugins, and install **Workstead** (or install from this folder's path).
4. Open **Workstead** in the sidebar, enter its address and press **Connect**. Sign in, pick a workspace, approve, and you're back in Paperclip.
5. To give agents the tools, add the **Workstead** connector and install it for them.

There is no token to copy or renew. The connection is kept as an encrypted company secret, renews while it's in use, and ends when you press **Disconnect**.

For a Workstead in Docker on the same computer as Paperclip, use `http://host.docker.internal:8094`, and `http://localhost:8094` as the browser address.

## Good to know

- One connection reaches one Workstead workspace, so each Paperclip company can use its own.
- When an agent names its Paperclip ticket, asking twice returns the same Workstead ticket.
- Changes made from an outdated copy are refused, not saved over.
- Nothing is copied between the two by itself. Agents and people choose what goes into Workstead.
- Paperclip's server makes the calls to Workstead. The browser only passes the new connection to Paperclip's secret store.
