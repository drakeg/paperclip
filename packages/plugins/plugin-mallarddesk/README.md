# MallardDesk for Paperclip

Adds [MallardDesk](https://github.com/drakeg/mallarddesk) projects, tickets and documentation to Paperclip. Paperclip still assigns and runs the agents' work; MallardDesk keeps the plan and the paperwork.

- **Tickets**: a board for each project; open, start, close and reopen
- **Documentation**: read and edit project documents in Markdown, with every version kept in MallardDesk
- **Linked tasks**: open or link a ticket from a Paperclip task, and closing either one closes the other
- **Agent tools**: `list_projects`, `create_project`, `list_tickets`, `read_ticket`, `open_ticket`, `update_ticket`, `list_docs`, `read_doc`, `write_doc`, for the agents you choose

## Set up

1. Run a MallardDesk with the Connect button (`/connect/`) and create your admin account in it.
2. Build the app: `pnpm --filter @madmallard/paperclip-plugin-mallarddesk build`.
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
- A change made in Paperclip reaches MallardDesk right away. One made on the MallardDesk site also arrives at once when Paperclip has a public address (see below). Otherwise it takes up to 15 minutes, or until you open the task or its board in Paperclip. Paperclip checks only while a linked ticket is open; reopening the last closed one then shows up when you open it in Paperclip.
- Changes made from an outdated copy are refused, not saved over.
- Apart from the status of linked tickets, nothing is copied between the two by itself. Agents and people choose what goes into MallardDesk.
- Paperclip's server makes the calls to MallardDesk. The browser only passes the new connection to Paperclip's secret store.

## Hear of changes at once

MallardDesk can send Paperclip a signed message the moment a linked ticket changes. A hosted MallardDesk can only do that if the internet can reach your Paperclip, so this is off until you give an address.

1. Give Paperclip an `https://` address that works from outside, for example with a tunnel. A `localhost` address can't work with a hosted MallardDesk. Paperclip itself must stay behind its sign-in; only `/api/plugins/madmallard.mallarddesk/webhooks/changes` has to be reachable.
2. In Paperclip, open Settings, Plugins, MallardDesk, and enter it as **Paperclip's public address**.
3. Open the MallardDesk page. MallardDesk tries the address straight away, and the page says so if it can't be reached.

There is nothing else to copy. Messages are signed with a key that both sides work out from the connection, and unsigned or old ones are refused. A message only names the ticket; Paperclip then reads it over the normal connection. If messages stop arriving, the 15-minute check still catches up. If both run on your own computer, turn on "Let connected apps be on this server's own network" in MallardDesk's Settings and use an address such as `http://host.docker.internal:3100`.

## Renamed from Workstead

This app was called Workstead until version 0.4.0. Version 0.5.0 finishes the change: the folder is `packages/plugins/plugin-mallarddesk`, the plugin id `madmallard.mallarddesk`, the connector `mallarddesk` and the setting `mallarddeskUrl`.

To update, get the new code, run `pnpm install`, build the app and restart Paperclip. The server moves the installed app to its new names before it starts any app. The connection, linked tasks, agents' access and tool rules carry on, and nobody has to connect again.

- If the app isn't built yet, the server says so in its log, changes nothing, and tries again at the next start.
- Take a database backup before updating, as with any update. Going back to 0.4.0 means restoring it.
- The page is at `/mallarddesk`. The old `/workstead` address still opens it.
- Activity from before the update keeps the names it was recorded with.
- A connection saved with `madmallard-workstead.vercel.app` or `workstead-xi.vercel.app` uses `mallarddesk.vercel.app`. It is the same site.
