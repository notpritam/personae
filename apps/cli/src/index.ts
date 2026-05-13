// apps/cli/src/index.ts
// Personae CLI entry — routes named commands to handlers via commander.

import { Command } from "commander";
import { extensionPair } from "./commands/extension-pair.js";
import { extensionStatus } from "./commands/extension-status.js";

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

void program.parseAsync(process.argv);
