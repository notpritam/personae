// scripts/register-daemon.ts
// Registers a launchd plist on macOS so the backend auto-starts on login.

import { writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

const PLIST_PATH = join(homedir(), "Library/LaunchAgents/com.personae.daemon.plist");
const REPO = process.cwd();
const NODE_BIN = execSync("which node").toString().trim();

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.personae.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${REPO}/apps/server/dist/index.js</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${homedir()}/.personae/logs/daemon.out.log</string>
  <key>StandardErrorPath</key><string>${homedir()}/.personae/logs/daemon.err.log</string>
</dict>
</plist>
`;

async function main(): Promise<void> {
  await mkdir(join(homedir(), ".personae/logs"), { recursive: true });
  await mkdir(join(homedir(), "Library/LaunchAgents"), { recursive: true });
  await writeFile(PLIST_PATH, plist);
  execSync(`launchctl load -w "${PLIST_PATH}"`);
}

void main();
