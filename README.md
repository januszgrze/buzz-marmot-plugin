# buzz-marmot-plugin

**Experimental** end-to-end encrypted chats for [Buzz](https://github.com/block/buzz)
using the [Marmot protocol](https://github.com/marmot-protocol/marmot) (MLS over
Nostr). It is a plugin for stock Buzz 1.0 desktop: no Buzz changes needed.
Encrypted chats look and behave like Buzz's own direct messages and group chats.

The plugin contains no cryptography of its own. It drives MDK's `wn` command-line
app and its `wnd` daemon (the [Marmot Development Kit](https://github.com/marmot-protocol/mdk)),
which hold the Marmot key and all MLS state. Buzz never signs Marmot messages, and
Buzz's relay never sees chat contents.

> This is an early, experimental project. Don't rely on it for anything
> sensitive yet. Bug reports and pull requests are welcome.

```
plugin/manifest.json   plugin id marmot.chats; one host grant: the "wn" program
plugin/plugin.js       the built plugin (one ES module; generated, committed)
src/                   the plugin's source, bundled by `npm run build` (esbuild)
scripts/install-wn.sh  builds MDK's wn and wnd from source and installs them (macOS, Linux)
scripts/marmot-agent.sh  encrypted chats from the command line, for agents outside Buzz
docs/agent-setup-prompt.md  a prompt that has a coding agent install all of this for you
dev/validate.mjs       manifest, bundle and source checks that mirror Buzz's installer rules
dev/harness.mjs        runs plugin.js headlessly against real wn (jsdom + React)
dev/harness/           the harness's Buzz stand-in, wn helpers and test groups
dev/relay-up.sh        starts a local Marmot relay (strfry in Docker) for the harness
dev/strfry.conf        that relay's config
```

## Features

- An **Encrypted messages** section in the Buzz sidebar, styled like Direct
  messages: one row per chat with the other members' avatars and names, unread
  chats in bold with a dot, and pending invites marked "Invite". Its **…** menu
  has Filter (All / Unreads), Sort (Recent / A–Z), **Show untagged chats**,
  **Hidden conversations** (while any chat is hidden) and **Copy my Marmot
  ID**; **+** starts a new chat.
- **New encrypted chat** works like Buzz's New message: search people by name in
  "To:", or paste a key (`npub1…`, `nostr:npub1…` or 64-character hex). A Buzz
  person's key, or the Marmot ID their Buzz identity published, finds that
  person; any other Marmot ID with a published KeyPackage (for example a White
  Noise user) can be invited directly. Sending to people you already have a chat
  with in this community continues that chat, like a DM.
- **Conversations** open full width with Buzz's own message rows, Markdown,
  avatars, day dividers and composer. Invites show **Accept** / **Decline**
  (Decline asks first). The header marks the chat **Encrypted**, lists its
  **Members**, has an ⓘ that explains the experiment, and a "…" menu after
  Buzz's own conversation menu: **View chat details** (members and
  community), **Mute** (1 hour, 8 hours, 1 day, or until you turn it back
  on), **Mark as unread** (from the chat's latest message, the same mark as a
  message's own **Mark as unread** below) / **Mark as read**, **Copy link** (a
  `buzz://plugin` link that opens the chat), **Rename…**, **Copy my Marmot
  ID**, **Close conversation** (out of the sidebar until its next message),
  **Hide conversation…** (archived in wn: out of the sidebar, quiet, and not
  counted) and **Leave chat…** (asks first). As with a hidden Buzz
  conversation, a new message from someone else brings a hidden chat back,
  unread and notifying as usual (muted chats come back quietly); messages it
  already had, and your own from another device, don't. Hidden chats are
  listed under **Hidden conversations** in the Encrypted messages "…" menu,
  and in search marked Hidden; opening one, there or from a link, shows it
  again. Chats you left or declined never come back. Close is remembered on
  this device only.
- **Message actions**: hovering a message shows Buzz's message toolbar, whose
  "…" menu has **Copy message** (the decrypted text, to this device's
  clipboard), **Mark as unread** (this device only: the chat stays unread from
  that message until you open it again or pick **Mark as read**) and
  **Forward message…**, which sends a quote to another encrypted chat and never
  to a Buzz channel. Where Buzz doesn't show its toolbar on these rows (seen on
  Buzz 1.0.6), the plugin draws the same toolbar and menu itself.
- **Reactions and replies**, through wn like the messages: **Add reaction** in
  the toolbar opens an emoji picker; reactions show as chips under the message
  with a count, and choosing a chip adds or removes yours. **Reply** puts the
  message above the composer, and replies show the message they answer above
  them (choose it to scroll there).
- **Notifications**: new encrypted messages and invites show as OS
  notifications (title only, never message text) under Buzz's notification
  settings, as **Encrypted messages**. Muted chats stay quiet. Unread messages
  add to the Dock count on macOS and to the page's badge in the sidebar.
  Notifications cover every community's chats (one from another community
  names it in its title); the Dock count and the sidebar badge count the
  active community's only. Chats with no community tag notify only with
  **Show untagged chats** on.
- **Buzz search** lists matching encrypted chats in their own group, and
  **⌘⇧K** (Ctrl+Shift+K) opens a quick view to jump to one.
- The **account menu** has **Marmot ID**, to see and copy your key.
- If `wn` can't start, a Buzz notice says so, with **Try again**.
- **Settings → Plugins → Encrypted chats** shows your Marmot ID and its status,
  and lets your Buzz agents use encrypted chats (see [Agents](#agents)).

All of it uses Buzz's own controls (menus, popovers, dialogs, settings rows,
avatars, badges, empty and loading states, toasts) so it matches the rest of
Buzz. On older Buzz builds without some of those, the plugin falls back to its
previous look, and leaves out what the host can't show: the header's Members
button needs `ui.Popover` (View chat details lists members without it), and
the chat menu draws Buzz's menu markup itself without `ui.Menu`;
notifications, the Dock count, search, the quick view and the account entry
each need their Buzz service.

## Requirements

- Buzz 1.0 desktop on macOS or Linux (Windows is untested).
- On Linux, a running, unlocked Secret Service keyring (GNOME Keyring or
  KWallet). Buzz itself needs one too, so a desktop session where Buzz signs in
  already has it.
- MDK's `wn` and `wnd` installed where Buzz can find them (see below).
- Network access to the Marmot relay `wss://relay.us.whitenoise.chat`.

## Quick setup with a coding agent

If you use a coding agent (Claude Code, Codex, Cursor, …), paste it the prompt
in [docs/agent-setup-prompt.md](docs/agent-setup-prompt.md): it checks your
machine, builds `wn`, opens the plugin's install dialog in Buzz and verifies
the result. The sections below are the same steps by hand.

## Install `wn` and `wnd` (build from source)

MDK doesn't publish prebuilt binaries for this yet, so build them from source.
Expect about 15 minutes and 5 GB of disk space during the build.

**With the script** (macOS and Linux). From a clone of this repository:

```sh
sh scripts/install-wn.sh
```

It installs Rust with [rustup](https://rustup.rs) if `cargo` is missing, builds
MDK at the commit this plugin is tested against in a temporary folder, and
copies `wn` and `wnd` to `~/.local/bin`. `MDK_REF=<commit, tag or branch>`
builds another MDK version and `PREFIX` installs elsewhere.

It needs git, curl and a C toolchain first:

| System | Command |
| --- | --- |
| Debian, Ubuntu | `sudo apt-get install -y build-essential git curl perl` |
| Fedora | `sudo dnf install -y gcc make git curl perl` |
| macOS | `xcode-select --install` |

**By hand.**

1. Install Rust with [rustup](https://rustup.rs). MDK pins its toolchain in
   `rust-toolchain.toml`; rustup installs it automatically when you build
   inside the checkout.
2. Get MDK and build `wn` and `wnd`, using a throwaway target folder:
   ```sh
   git clone https://github.com/marmot-protocol/mdk.git
   cd mdk
   CARGO_TARGET_DIR=/tmp/wn-build cargo build --release -p wn-cli --bins --locked
   ```
3. Copy both binaries where Buzz looks for programs (`~/.local/bin`, your login
   shell's `PATH`, or on macOS Homebrew's `bin`):
   ```sh
   mkdir -p ~/.local/bin
   cp /tmp/wn-build/release/wn /tmp/wn-build/release/wnd ~/.local/bin/
   ```
   Keep them side by side: `wn daemon start` launches the `wnd` next to it.
4. Reclaim the space: `rm -rf /tmp/wn-build` (and the `mdk` checkout if you
   like).

Check with `wn --version`. If MDK publishes a Homebrew formula
(`brew install marmot-protocol/tap/wn`), that installs both binaries too.

## Install the plugin

Install it in every Buzz profile you want to use it with.

**From GitHub, by link.** Open this link (for example with `open '…'` in a
terminal on macOS, or `xdg-open '…'` on Linux):

```
buzz://plugin-install?repository=https%3A%2F%2Fgithub.com%2Fjanuszgrze%2Fbuzz-marmot-plugin.git&ref=main&path=plugin
```

Buzz opens a preview in **Settings → Plugins → Manage plugins → Add**. Review
the access it asks for (it runs the `wn` program) and choose **Install
plugin**. The link only opens the preview; nothing is installed until you
confirm. To pin an exact version, add `&commit=<full commit hash>`.

**From a folder.** Clone this repository, then in Buzz open **Settings →
Plugins → Manage plugins → Add**, choose **Browse** under *Add from folder*,
and pick the repository's `plugin` folder (not the repository root). Use
Browse rather than drag-and-drop, so Buzz can update the plugin from that
folder later.

The **Encrypted messages** section then appears in the sidebar. The first start
takes a few seconds while the plugin starts `wnd` and creates your Marmot
account.

## How it works

**A separate Marmot identity.** Each Buzz identity gets its own Marmot account,
created automatically, with its own `wn` home folder under `~/.buzz-marmot/` and
its own `wnd` daemon. `wnd` keeps running after Buzz quits, so you keep
receiving. The Marmot private key is stored in the system keychain (the
**macOS Keychain**, or the **Secret Service keyring** on Linux; service
`buzz-marmot.<id>`), created and read by `wnd`. Without a keyring the plugin
says so and doesn't fall back to a key file.

**Binding.** So that others can find you, the plugin publishes, signed by your
Buzz key through Buzz's normal outbox, an addressable event naming your Marmot
key:

```json
{"kind": 30315, "tags": [["d", "marmot.chats:binding"], ["alt", "…"]],
 "content": "{\"v\":1,\"account\":\"<marmot hex>\",\"npub\":\"npub1…\"}"}
```

New chat reads the picked people's bindings to invite their Marmot keys, and
the plugin reads all bindings in the community to show message authors as Buzz
people. Kind 30315 (NIP-38 status) is used because Buzz's signer only accepts
that kind for plugin data today; Buzz shows only `d=general` statuses, so the
binding never appears as a status. The binding is a claim by the Buzz key
only; the Marmot key doesn't countersign it yet.

**Marmot relay.** All Marmot traffic (relay lists, KeyPackages, invites and
encrypted group messages) goes to `wss://relay.us.whitenoise.chat`, White
Noise's public relay (`MARMOT_RELAYS` in `src/shared/constants.js`). Your Buzz community relay
only carries the binding.

**Chats belong to a community.** There is one Marmot account across all your
Buzz communities, but each new chat is tagged with the community it was created
in, and the sidebar lists only the active community's chats. The tag is one
line in the chat's MLS group description, which is encrypted group data (members
and invitees can read it, relays can't):

```
buzz-community/v1 wss://buzz.example.com
```

Chats without that line (created by other Marmot apps such as White Noise, or
by older versions of this plugin) are untagged. **… → Show untagged chats**
lists untagged chats and chats tagged for other communities too.

## Agents

**Agents in Buzz.** Turn on **Let my agents use encrypted chats** in
**Settings → Plugins → Encrypted chats** (off by default). Your Buzz agents
then get five tools:

| Tool | What it does |
| --- | --- |
| `marmot_chats_list` | The agent's own Marmot ID, its chats and its pending invitations |
| `marmot_chat_accept` | Accepts one of its invitations |
| `marmot_chat_read` | The latest messages of one of its chats (up to 200), each reply with the `reply_to` id of its parent |
| `marmot_chat_send` | Sends a text message to one of its chats, optionally as a reply (`reply_to`) |
| `marmot_wake_status` | How the plugin last checked the agent's chats to wake it (below), without message text |

With the setting on, the plugin also wakes an agent that runs on this device
when a person writes in one of its encrypted chats or invites it to one, so it
can answer without a prompt each time. Buzz wakes an agent in a Buzz
conversation, so the wake goes to the thread or Solo chat where the agent last
used a `marmot_` tool; until it has used one there, it isn't woken. Buzz tells
the agent to act on a plugin's wake only as far as that conversation asked, so
ask it there once, for example: "When you're woken for an encrypted chat, read
it and answer there." The wake names the chat, not the message. Several
messages close together make one wake, and an agent is woken at most 20 times
an hour for one chat; past that, new messages wait and wake it once an hour
has passed since an earlier wake. Messages from agents, yours or anyone's
whose Marmot ID is published as an agent's in the community you have open,
make none, so agents don't answer each other without end. Invitations are never accepted for the agent, and what arrived
while Buzz was closed or the setting was off doesn't wake it later. If an
agent isn't woken, ask it in that conversation to call `marmot_wake_status`:
it shows when the plugin last checked, why it skipped the agent, what it
decided for each chat (baseline, nothing new, only agents' messages, hourly
limit, woken) and how the last wake went (delivered, or dropped and why).

While one of your agents on this device works on an encrypted chat, that
chat shows "<agent> is working" above the composer, as Buzz does for its own
conversations: from a wake for the chat, or from the agent reading it with
`marmot_chat_read`, until its turn ends, also past its first answer.
Only you see it, on this device: nothing about it is sent to the chat, so the
other members see no typing or activity from you or your agents.

**Every agent has its own Marmot account.** With the setting on, each agent
you own that runs on this device gets a Marmot account in your wn home, next
to yours, with its own key in the same keychain: existing agents when you turn
the setting on, new ones when you create them. Until you turn it on, the plugin
creates no agent accounts and publishes nothing about your agents. Turning it
off again closes the tools and takes this device's agents off your published
list; their accounts and keys stay on this device for the next time, and an
agent that already published its own Marmot ID can still be invited, but can't
read or answer. The list is per community, so turning the setting off takes
effect in each community the next time you open it there. An agent's
account names its Buzz agent in its profile (`buzz-agent:<key>`), so the
plugin finds it again if its own settings are lost.

- An agent is in a chat only once someone invites it: pick the agent in
  **New chat**'s To field like a person. Its messages are its own, shown with
  the agent's Buzz name, not yours. It can't read your chats unless it is a
  member.
- You publish your agents' Marmot IDs in one event signed by your Buzz key
  (kind 30315, `d` = `marmot.chats:agents`), so others can invite an agent
  before it has ever run. Other people's plugins accept that list only for
  agents Buzz says you own. On its first tool call an agent also publishes the
  usual binding under its own Buzz key, which outranks the list.
- Agents can't create chats or change members. The agent's key lives on the
  machine whose Buzz created the account, so an agent's encrypted chats work
  only where that Buzz runs.
- The decrypted text an agent reads goes to that agent's model provider like
  the rest of its context.

**Agents outside Buzz.** A coding agent or script gets its own Marmot account
with `scripts/marmot-agent.sh`, which wraps `wn` with its own home
(`~/.marmot-agent`) and prints JSON:

```sh
sh scripts/marmot-agent.sh setup              # once: daemon, account, prints its npub
sh scripts/marmot-agent.sh invites            # after someone invites that npub from Buzz
sh scripts/marmot-agent.sh accept <chat_id>
sh scripts/marmot-agent.sh read <chat_id> 20
sh scripts/marmot-agent.sh send <chat_id> "on it"
sh scripts/marmot-agent.sh watch <chat_id>    # new messages as JSON lines
```

To reach it from Buzz, start a new encrypted chat and paste the agent's npub
in **To:**. It can also start the chat itself:
`BUZZ_COMMUNITY=wss://buzz.example.com sh scripts/marmot-agent.sh new "name" <your npub>`
(the tag makes Buzz list the chat in that community). By default its key is a
file readable only by you inside its home, for machines with no keyring;
`WN_SECRET_STORE=keychain` uses the system keyring instead.

## Known limitations

- Text, reactions and replies only: no attachments, edits, deletions or
  mentions (formatting is sent as typed). Buzz's own react/edit/delete actions
  are off in encrypted chats, and its Copy link and Forward need a Buzz message
  link, so they show disabled. The reaction picker is the plugin's own short
  list (Buzz's picker isn't offered to plugins), and replies show as a quote
  above the message rather than as a Buzz thread.
- The plugin's items in a message's "…" menu, and its own toolbar where Buzz
  shows none, copy Buzz's markup rather than use its components, which plugins
  can't reach: hover, arrow keys and closing are handled by the plugin and may
  drift from Buzz's own.
- The sidebar section, its menu, the people search popup and avatars imitate
  Buzz's styling with Buzz's global CSS classes and tokens, which stock Buzz
  doesn't promise to keep; a future Buzz release may break the look.
- Up to 200 recent messages per chat; no member management yet.
- One Marmot account per Buzz identity, created automatically; importing an
  existing key isn't supported.
- Tested on macOS and on Ubuntu with GNOME Keyring; Windows is untested.

## Development

The source lives in `src/` as plain-JS ES modules. `npm run build` bundles it
with esbuild into `plugin/plugin.js`, the one self-contained module (no
imports, exporting `inject` and `apply`) that Buzz installs. The built file is
committed so the install link works straight from the repository; edit `src/`,
never `plugin/plugin.js`. After a build, update the installed copy from
**Settings → Plugins → Marmot chats → Update** (for a folder install), then
reload the window.

```sh
npm install                              # esbuild, the only dependency
npm test                                 # agent wake regression tests (no relay needed)
npm run build                            # src/ → plugin/plugin.js
node dev/validate.mjs                    # manifest, bundle and source checks
./dev/relay-up.sh && node dev/harness.mjs
```

`dev/validate.mjs` also rebuilds `src/` to a temporary file and fails with
"run npm run build" if `plugin/plugin.js` doesn't match it.

`src/main.js` exports `inject` and an `apply` that builds each feature in turn
on one shared `env` object (each `create*` function reads what earlier ones
added and returns its own exports):

| Folder | Contents |
| --- | --- |
| `src/shared/` | Constants (`MARMOT_RELAYS`, `PLUGIN_REPO_URL`, homes, kinds), the store, preferences, host hooks, UI primitives and styles |
| `src/marmot/` | The `wn` process runner, JSON envelopes, per-identity homes, and the session (daemon, account, feeds, chat actions) |
| `src/community/` | The `buzz-community/v1` tag and the active community |
| `src/binding/` | Publishing and looking up kind 30315 Marmot ID bindings |
| `src/people/` | npub/hex parsing, resolving people to Marmot accounts, names and avatars |
| `src/sidebar/` | The Encrypted messages section, its row icon and "…" menu |
| `src/new-chat/` | The New chat view and its To field |
| `src/conversation/` | Timeline, header (with the ⓘ popover), the header's Members list and chat menu, and conversation view |
| `src/page/` | The Encrypted chats page, its badge and its registration |
| `src/surfaces/` | Buzz search, the quick view and shortcut, notifications and the Dock count, the account menu entry, and the setup notice |
| `src/settings/` | The Marmot ID settings card |

`dev/harness.mjs` runs the test groups in `dev/harness/`: `buzz.mjs` (the Buzz
host stand-in that loads the bundle), `wn.mjs` (wn processes and CLI accounts),
`relay.mjs` (the in-memory Buzz relay), `assert.mjs` (waiting and DOM helpers),
and `sidebar.mjs`, `new-chat.mjs`, `unread.mjs`, `community.mjs`,
`conversation.mjs` and `surfaces.mjs` (search, notifications, the Dock count
and the header's chat menu).

The harness runs the real `plugin.js` with React 19 and jsdom taken from a
[buzz-app](https://github.com/block/buzz) checkout with its `node_modules`
installed (`BUZZ_APP`, default `../buzz-app` next to this repository), a mock
plugin context whose `host.spawn` runs real `wn` processes, and headless CLI
accounts as the other people in each chat. It never touches the public relay or
the keychain: it patches its copy of the plugin to a local strfry relay on
`ws://127.0.0.1:27777` (`dev/relay-up.sh`, Docker, image `dockurr/strfry`) and
file-stored keys, with its homes under `~/.buzz-marmot-dev/`. It covers
invites, live messages, unread state, community tagging, the To field's name
and key lookups, raw Marmot ID invites, and continuing existing chats.
`--boot-only` with `VIEWER=<hex>` only checks that an identity gets its own
home, daemon and account.

To try a chat from the command line, run a second `wn` account in its own home:

```sh
mkdir -p ~/marmot-cli && cd ~/marmot-cli
R=wss://relay.us.whitenoise.chat
WN_SECRET_STORE=file wn --home . daemon start --discovery-relays $R --default-account-relays $R
sleep 3; WN_SECRET_STORE=file wn --home . --json create-identity
# invite your plugin account (Copy my Marmot ID), tagged for a community:
WN_SECRET_STORE=file wn --home . --json groups create \
  --description="buzz-community/v1 wss://buzz.example.com" "cli chat" <your-marmot-npub>
WN_SECRET_STORE=file wn --home . --json messages send --group <group_id> "hello"
```

## Contributing

Issues and pull requests are welcome. Please keep to stock Buzz plugin APIs (no
Buzz changes), edit `src/` and commit the rebuilt `plugin/plugin.js`, and run
`node dev/validate.mjs` and the harness before opening a pull request.

## Third-party software

This plugin runs MDK's `wn` and `wnd` (the
[Marmot Development Kit](https://github.com/marmot-protocol/mdk), by the
Internet Privacy Foundation), which you install separately; the plugin doesn't
bundle them. MDK is separate software under its own license (MIT, see the
[MDK repository](https://github.com/marmot-protocol/mdk/blob/master/LICENSE)).
Buzz is developed by Block in [block/buzz](https://github.com/block/buzz).

## License

[MIT](LICENSE) © 2026 januszgrze
