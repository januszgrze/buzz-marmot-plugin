# Set up encrypted chats with an agent

Paste the prompt below into a coding agent that can run commands on your
computer (Claude Code, Codex, Cursor, Goose, …). It needs Buzz desktop already
installed, on macOS or Linux. The build takes about 15 minutes and you confirm
one install dialog in Buzz at the end.

````text
Set up end-to-end encrypted chats in my Buzz desktop app by installing the
buzz-marmot-plugin (https://github.com/januszgrze/buzz-marmot-plugin). Buzz is
already installed. Do the steps in order, run the commands yourself, and stop
and tell me only where a step says to ask me.

Rules
- Don't use sudo without asking me first, and tell me the exact command.
- Never print, copy or move private keys. My own Marmot key stays in the
  system keychain, where the plugin puts it: don't set WN_SECRET_STORE=file
  for it or write it to a file.
- Don't modify Buzz or its data folders. The plugin installs through Buzz's
  own install dialog, which I confirm.
- Don't send any test message to my real chats.

1. Check the machine
   - `uname -sm`. Continue on macOS (Darwin) or Linux. On Windows stop: it is
     not supported.
   - Confirm Buzz is installed: macOS `ls -d /Applications/Buzz.app
     ~/Applications/Buzz.app 2>/dev/null`; Linux `command -v buzz` or
     `xdg-mime query default x-scheme-handler/buzz`. If you can't find it, ask
     me where it is rather than installing it.
   - Need about 5 GB free in the temporary folder: `df -h "${TMPDIR:-/tmp}"`.
   - Linux only: `echo "$DBUS_SESSION_BUS_ADDRESS"` must be non-empty and a
     keyring must answer:
     `busctl --user status org.freedesktop.secrets >/dev/null 2>&1 && echo keyring ok`
     (or `gdbus call --session --dest org.freedesktop.secrets --object-path
     /org/freedesktop/secrets --method org.freedesktop.DBus.Peer.Ping`).
     If there is none, stop and tell me to log in to a desktop session with
     GNOME Keyring or KWallet running and unlocked. Don't work around it.

2. Install build tools (skip what is present)
   Check: `for t in git curl cc make perl; do command -v $t >/dev/null || echo "missing $t"; done`
   - macOS: `xcode-select -p` fails → run `xcode-select --install` and ask me
     to finish the dialog.
   - Debian/Ubuntu: `sudo apt-get install -y build-essential git curl perl`
   - Fedora: `sudo dnf install -y gcc make git curl perl`
   - Arch: `sudo pacman -S --needed base-devel git curl perl`

3. Build and install wn and wnd
   If `~/.local/bin/wn --version` already works and `~/.local/bin/wnd` exists,
   skip this step. Otherwise:
   ```
   git clone --depth 1 https://github.com/januszgrze/buzz-marmot-plugin.git ~/buzz-marmot-plugin \
     || git -C ~/buzz-marmot-plugin pull --ff-only
   sh ~/buzz-marmot-plugin/scripts/install-wn.sh
   ```
   It installs Rust with rustup if needed, builds MDK at the tested commit and
   copies `wn` and `wnd` to `~/.local/bin`. It takes about 15 minutes: run it
   in the background or with a long timeout and wait for it; don't restart it.
   Verify: `~/.local/bin/wn --version` prints a version and `ls -l
   ~/.local/bin/wnd` shows the file. Buzz looks in `~/.local/bin` itself, so
   my PATH needs no change.

4. Install the plugin in Buzz
   Make sure Buzz is running and I'm signed in, then open this link:
   - macOS: `open 'buzz://plugin-install?repository=https%3A%2F%2Fgithub.com%2Fjanuszgrze%2Fbuzz-marmot-plugin.git&ref=main&path=plugin'`
   - Linux: `xdg-open 'buzz://plugin-install?repository=https%3A%2F%2Fgithub.com%2Fjanuszgrze%2Fbuzz-marmot-plugin.git&ref=main&path=plugin'`
   Buzz shows a preview under Settings → Plugins. Ask me to review it (it asks
   to run the `wn` program) and click **Install plugin**, and wait for me to
   say it's done. If the link doesn't open Buzz, tell me to open Settings →
   Plugins → Manage plugins → Add → Browse and pick `~/buzz-marmot-plugin/plugin`.

5. Verify
   After I confirm, wait 20 seconds, then:
   - `ls -d ~/.buzz-marmot/*/*/` shows one folder: my Marmot home.
   - `pgrep -fl wnd` shows a running `wnd`.
   - In that folder, `WN_SECRET_STORE=keychain WN_KEYCHAIN_SERVICE="buzz-marmot.$(basename "$PWD")" wn --home . --json accounts list`
     shows one account with `"local_signing": true`. Note its `npub`.
   Then ask me to confirm that the sidebar has an **Encrypted messages**
   section.

6. If something fails
   - "Encrypted chats are not available" mentioning `wn`: `wn` or `wnd` is
     missing from `~/.local/bin`; redo step 3, then quit and reopen Buzz.
   - It mentions the keyring or keychain: unlock the keyring (Linux) or allow
     the keychain prompt (macOS), then click **Try again** in Buzz.
   - No account after a minute: check that `wss://relay.us.whitenoise.chat` is
     reachable (`curl -sI https://relay.us.whitenoise.chat | head -1`), then
     **Try again**.
   - The build fails: show me the last 30 lines of its output; don't retry
     with different versions.

7. Report
   Tell me: the `wn` version, my Marmot npub, where the home folder is, and
   that others can now start an encrypted chat with me from Buzz's
   **Encrypted messages → +**. Mention that I can let my Buzz agents use
   encrypted chats under Settings → Plugins → Encrypted chats, which is off by
   default.
````

To also give that agent its own encrypted identity (so it can message you and
others without Buzz), add: "Then create a separate Marmot account for yourself:
run `sh ~/buzz-marmot-plugin/scripts/marmot-agent.sh setup` and tell me the
npub it prints. That account is yours, not mine, and its key is kept in a file
under `~/.marmot-agent`; the keychain rule above is about my key only." See
[Agents](../README.md#agents).
