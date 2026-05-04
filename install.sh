#!/usr/bin/env bash
# install.sh
# Personae installer. Verifies Node 22+, installs deps, builds, registers daemon.

set -euo pipefail

echo "Installing Personae..."

# 1. Node check
NODE_VERSION=$(node -v 2>/dev/null || echo "missing")
if [[ "$NODE_VERSION" == "missing" || ! "$NODE_VERSION" =~ ^v(22|23|24) ]]; then
  echo "ERROR: Node 22+ required (have: $NODE_VERSION)"
  echo "Install via: https://nodejs.org/"
  exit 1
fi

# 2. pnpm check
if ! command -v pnpm > /dev/null; then
  echo "Installing pnpm..."
  npm install -g pnpm
fi

# 3. Install deps
pnpm install --frozen-lockfile

# 4. Build
pnpm build

# 5. Workspace dir
mkdir -p "${HOME}/.personae"

# 6. Daemon registration (mac only for now)
if [[ "$(uname)" == "Darwin" ]]; then
  pnpm exec tsx scripts/register-daemon.ts
  echo "Daemon registered at ~/Library/LaunchAgents/com.personae.daemon.plist"
fi

echo ""
echo "Done. Open http://localhost:7878 in your browser."
