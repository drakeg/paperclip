# MallardDesk for Paperclip

Adds [MallardDesk](https://github.com/drakeg/mallarddesk) projects, tickets and documentation to Paperclip. Paperclip still assigns and runs the agents' work; MallardDesk keeps the plan and the paperwork.

- **Tickets**: a board for each project; open, start, close and reopen
- **Documentation**: read and edit project documents in Markdown, with every version kept in MallardDesk
- **Linked tasks**: open or link a ticket from a Paperclip task, and closing either one closes the other
- **Agent tools**: `list_projects`, `create_project`, `list_tickets`, `read_ticket`, `open_ticket`, `update_ticket`, `list_docs`, `read_doc`, `write_doc`, for the agents you choose

## Set up

1. Run a MallardDesk with the Connect button (`/connect/`) and create your admin account in it.
2. Build the app: `pnpm --filter @madmallard/paperclip-plugin-workstead build`.
3. In Paperclip, open Settings, then Plugins, and install **MallardDesk** (or install from this folder's path).
4. Open **MallardDesk** in the sidebar. The address is filled in as `https://mallarddesk.vercel.app`; change it if you run your own. Press **Connect**. Sign in, pick a workspace, approve, and you're back in Paperclip.
5. To give agents the tools, add the **MallardDesk** connector and install it for them.

There is no token to copy or renew. The connection is kept as an encrypted company secret, renews while it's in use, and ends when you press **Disconnect**.

For a MallardDesk in Docker on the same computer as Paperclip, use `http://host.docker.internal:8094`, and `http://localhost:8094` as the browser address.

## Good to know

- One connection reaches one MallardDesk workspace, so each Paperclip company can use its own.
- A task has one ticket. When an agent names its Paperclip task, asking twice returns the same ticket.
- When you link a ticket, it takes the task's status. After that, closing or reopening either one does the same to the other. A reopened ticket puts its task back to To do.
- A task's progress shows on its ticket. Moving an open ticket between columns doesn't change the task, so it never starts an agent.
- Agents can't close a linked ticket while its task is open, because that would skip the task's review. They finish the task instead.
- A change made in Paperclip reaches MallardDesk right away. One made on the MallardDesk site takes up to 15 minutes, or until you open the task or its board in Paperclip. Paperclip checks only while a linked ticket is open; reopening the last closed one shows up when you open it in Paperclip.
- Changes made from an outdated copy are refused, not saved over.
- Apart from the status of linked tickets, nothing is copied between the two by itself. Agents and people choose what goes into MallardDesk.
- Paperclip's server makes the calls to MallardDesk. The browser only passes the new connection to Paperclip's secret store.

## Renamed from Workstead

This app was called Workstead until version 0.4.0. Update the code, build it and restart Paperclip; connections, linked tasks and agents' access carry on without doing anything.

- The folder, the package name, the plugin id (`madmallard.workstead`), the connector (`workstead`) and the `worksteadUrl` setting keep the old name. Paperclip stores them with every installation, so renaming one would disconnect it.
- The page is now at `/mallarddesk`. The old `/workstead` address still opens it.
- A connection saved with `madmallard-workstead.vercel.app` or `workstead-xi.vercel.app` uses `mallarddesk.vercel.app` from now on. It is the same site.
- A connector you already installed keeps the name it was given then. You can rename it in Paperclip.
