// apps/server/src/exec.ts
// Shared subprocess helper for the `claude` CLI shell-outs. Lifted out of the
// per-feature replier modules so they aren't each carrying an identical
// spawn-and-buffer implementation. Tests still inject a fake by passing
// `{ exec }` through the feature module's options.

import { spawn } from "node:child_process";

export type ExecFn = (
  cmd: string,
  args: string[],
  stdin: string,
) => Promise<{ code: number; stdout: string; stderr: string }>;

export const defaultExec: ExecFn = (cmd, args, stdin) =>
  new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    p.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    p.stdin.write(stdin);
    p.stdin.end();
  });
