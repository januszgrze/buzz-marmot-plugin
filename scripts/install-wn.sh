#!/bin/sh
# Builds MDK's `wn` and `wnd` from source and installs them side by side in
# ~/.local/bin (macOS and Linux). Needs git, curl and a C toolchain; installs
# rustup if cargo is missing. Takes about 15 minutes and 5 GB while building.
#
#   sh scripts/install-wn.sh
#
# Env: MDK_REF (commit, tag or branch; default: the commit below, the one this
# plugin is tested against), MDK_REPO, PREFIX (default ~/.local), BUILD_DIR
# (default: a temporary folder, removed afterwards).
set -eu

MDK_REPO="${MDK_REPO:-https://github.com/marmot-protocol/mdk.git}"
MDK_REF="${MDK_REF:-4d461898d16288be7efa2647b62a57062a4a9fec}"
PREFIX="${PREFIX:-$HOME/.local}"

say() { printf '==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

os="$(uname -s)"
case "$os" in
  Linux | Darwin) ;;
  *) die "unsupported system $os (macOS and Linux only)" ;;
esac

# macOS ships cc and git as stubs that only prompt to install the tools.
if [ "$os" = Darwin ] && ! xcode-select -p >/dev/null 2>&1; then
  die "the Xcode command line tools are missing. Install them: xcode-select --install"
fi
missing=""
for tool in git curl cc make perl; do
  command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"
done
if [ -n "$missing" ]; then
  if [ "$os" = Linux ]; then
    die "missing:$missing. On Debian/Ubuntu: sudo apt-get install -y build-essential git curl perl
       On Fedora: sudo dnf install -y gcc make git curl perl"
  fi
  die "missing:$missing. Install the Xcode command line tools: xcode-select --install"
fi

if ! command -v cargo >/dev/null 2>&1 && [ -f "$HOME/.cargo/env" ]; then
  . "$HOME/.cargo/env"
fi
if ! command -v cargo >/dev/null 2>&1; then
  say "Installing Rust with rustup"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
  . "$HOME/.cargo/env"
fi

if [ -n "${BUILD_DIR:-}" ]; then
  build="$BUILD_DIR"
  mkdir -p "$build"
  build="$(cd "$build" && pwd)"
else
  build="$(mktemp -d "${TMPDIR:-/tmp}/wn-build.XXXXXX")"
  trap 'rm -rf "$build"' EXIT INT TERM
fi

say "Fetching MDK $MDK_REF"
if [ ! -d "$build/mdk/.git" ]; then
  git init -q "$build/mdk"
  git -C "$build/mdk" remote add origin "$MDK_REPO"
fi
git -C "$build/mdk" remote set-url origin "$MDK_REPO"
git -C "$build/mdk" fetch -q --depth 1 origin "$MDK_REF"
git -C "$build/mdk" checkout -q --detach FETCH_HEAD

say "Building wn and wnd (about 15 minutes)"
# MDK pins its Rust toolchain in rust-toolchain.toml; rustup installs it here.
(cd "$build/mdk" && CARGO_TARGET_DIR="$build/target" cargo build --release -p wn-cli --bins --locked)

# `wn daemon start` launches the wnd next to it, so keep them side by side.
mkdir -p "$PREFIX/bin"
for bin in wn wnd; do
  cp "$build/target/release/$bin" "$PREFIX/bin/$bin.new"
  mv -f "$PREFIX/bin/$bin.new" "$PREFIX/bin/$bin"
done
say "Installed $("$PREFIX/bin/wn" --version) in $PREFIX/bin"

# Buzz looks in ~/.local/bin itself; a custom PREFIX has to be on the login shell's PATH.
case ":$PATH:" in
  *":$PREFIX/bin:"*) ;;
  *) say "$PREFIX/bin is not on your PATH. To use wn in a terminal (or with a PREFIX other than ~/.local), add to your shell profile:
    export PATH=\"$PREFIX/bin:\$PATH\"" ;;
esac

if [ "$os" = Linux ] && [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
  say "No D-Bus session here. The plugin keeps your Marmot key in the Secret Service keyring (GNOME Keyring, KWallet), the same one Buzz needs; run Buzz from a desktop session where it is unlocked."
fi
