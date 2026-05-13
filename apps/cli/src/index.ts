// apps/cli/src/index.ts
// Personae CLI entry — routes named commands to handlers via commander.

import { Command } from "commander";
import { extensionPair } from "./commands/extension-pair.js";
import { extensionStatus } from "./commands/extension-status.js";
import { reply } from "./commands/reply.js";

const program = new Command();
program.name("personae").description("Personae CLI").version("0.0.0");

program
  .command("extension:pair")
  .option("--rotate", "rotate the secret")
  .description("Print the extension shared secret (or rotate it)")
  .action((opts: { rotate?: boolean }) => extensionPair(opts));

program
  .command("extension:status")
  .description("Show whether the extension is currently connected")
  .action(() => extensionStatus());

program
  .command("reply <avatar> <platform> <handle> <text>")
  .description("Send a reply through the extension (platform: instagram|facebook|whatsapp)")
  .action((avatar: string, platform: string, handle: string, text: string) =>
    reply(avatar, platform, handle, text),
  );

void program.parseAsync(process.argv);
