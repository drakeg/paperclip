# Creator Desk for Paperclip

Shows your YouTube channel from [Creator Desk](https://github.com/drakeg/creator-desk), and lets agents study it and leave suggestions. Nothing here can publish, reply, delete or change a setting.

- **Page**: channel totals, videos to review, what viewers ask for, competitor changes, saved ideas, and what each agent suggested
- **Agent tools**: the nine read tools from Creator Desk, plus `propose_idea` and `propose_video_draft`

## Set up

Needs Creator Desk 0.21.0 or later, open on the same computer as Paperclip with the channel selected.

1. In Creator Desk, open **Settings → AI agents** and turn on access. Create a key named **Paperclip** that may read and suggest, and copy it.
2. Build the app: `pnpm --filter @madmallard/paperclip-plugin-creator-desk build`.
3. In Paperclip, open Settings, then Plugins, and install **Creator Desk** (or install from this folder's path).
4. In the app's settings, add the key. If Paperclip runs in Docker, set the address to `http://host.docker.internal:47821`.
5. To give agents the tools, add the **Creator Desk** connector and install it for them.

## How it behaves

- You review every suggestion in Creator Desk: ideas under **Projects**, and video text under **Optimize → Saved versions**. You approve each field there.
- All agents share the one key. Their names are added to what they leave, and this page lists the last 50 suggestions made through Paperclip. It does not know whether you have used one yet.
- A key belongs to one channel. While another channel is open in Creator Desk, the page and the tools say so and stop.
- Creator Desk records each read in its activity list. The page makes five when you open it, reuses them for a minute, and never refreshes by itself.
- The key is stored as a company secret. It is sent only to `127.0.0.1`, `localhost` or `host.docker.internal`.
- Comments and competitor text come from other people. The tools tell agents to treat them as data.
