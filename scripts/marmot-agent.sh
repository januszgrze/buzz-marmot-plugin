#!/bin/sh
# Encrypted Marmot chats for an agent outside Buzz (Claude Code, Codex, a
# script): its own Marmot account, in its own wn home, talking to people who
# use the Buzz plugin or White Noise. Prints wn's JSON.
#
#   marmot-agent.sh setup                     start the daemon, create the account, print its npub
#   marmot-agent.sh id                        this account's npub (give it to people to be invited)
#   marmot-agent.sh chats                     chats and unread counts
#   marmot-agent.sh invites                   pending invitations
#   marmot-agent.sh accept <chat_id>          join an invited chat
#   marmot-agent.sh read <chat_id> [count]    latest messages, oldest first (default 30)
#   marmot-agent.sh send <chat_id> <text>     send a message
#   marmot-agent.sh watch [chat_id]           stream new messages as JSON lines until stopped
#   marmot-agent.sh new <name> <npub>...      create a chat and invite people
#   marmot-agent.sh stop                      stop the daemon
#
# Env: MARMOT_AGENT_HOME (default ~/.marmot-agent), MARMOT_RELAY (default
# wss://relay.us.whitenoise.chat), BUZZ_COMMUNITY (a Buzz relay URL such as
# wss://buzz.example.com: `new` tags the chat for it, so the Buzz plugin lists
# it in that community), WN_SECRET_STORE (default file: the key is a 0600 file
# in the home, for machines with no keyring; set keychain to use the system
# keyring).
set -eu

home="${MARMOT_AGENT_HOME:-$HOME/.marmot-agent}"
relay="${MARMOT_RELAY:-wss://relay.us.whitenoise.chat}"
export WN_SECRET_STORE="${WN_SECRET_STORE:-file}"
unset WN_HOME WN_SOCKET WN_ACCOUNT

command -v wn >/dev/null 2>&1 || PATH="$HOME/.local/bin:$PATH"
command -v wn >/dev/null 2>&1 || {
  echo "wn is not installed; run scripts/install-wn.sh first" >&2
  exit 1
}

wn_() { (cd "$home" && wn --home . --json "$@"); }
has_account() { wn_ accounts list 2>/dev/null | grep -q '"local_signing": *true'; }
need() {
  [ "$#" -ge 2 ] && [ -n "$2" ] || {
    echo "missing $1; see the usage at the top of $0" >&2
    exit 2
  }
}

cmd="${1:-}"
[ "$#" -gt 0 ] && shift
case "$cmd" in
  setup)
    mkdir -p "$home" && chmod 700 "$home"
    if ! wn_ daemon status 2>/dev/null | grep -q '"running": *true'; then
      wn_ daemon start --discovery-relays "$relay" --default-account-relays "$relay" >/dev/null
      sleep 3
    fi
    has_account || wn_ create-identity >/dev/null
    wn_ whoami
    ;;
  id) wn_ whoami ;;
  chats) wn_ sync >/dev/null 2>&1 || true; wn_ chats list ;;
  invites) wn_ sync >/dev/null 2>&1 || true; wn_ groups invites ;;
  accept) need chat_id "$@"; wn_ groups accept "$1" ;;
  read) need chat_id "$@"; wn_ messages list "$1" --limit "${2:-30}" ;;
  send)
    need chat_id "$@"
    group="$1"
    shift
    need text "$@"
    wn_ messages send --group "$group" "$*"
    ;;
  watch) wn_ messages subscribe ${1:+"$1"} --limit 0 ;;
  new)
    need name "$@"
    name="$1"
    shift
    need "an npub to invite" "$@"
    if [ -n "${BUZZ_COMMUNITY:-}" ]; then
      wn_ groups create "--description=buzz-community/v1 $BUZZ_COMMUNITY" "$name" "$@"
    else
      wn_ groups create "$name" "$@"
    fi
    ;;
  stop) wn_ daemon stop ;;
  *)
    sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//'
    [ -z "$cmd" ] || [ "$cmd" = help ] || exit 2
    ;;
esac
