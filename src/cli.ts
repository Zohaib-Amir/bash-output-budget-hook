#!/usr/bin/env node
// Command hook entrypoint: hook input JSON on stdin, hook output JSON on stdout, always exit 0.
import { budgetBashOutput, configFromEnv } from "./hook.js";

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  let output: object = {};
  try {
    output = budgetBashOutput(JSON.parse(input), configFromEnv());
  } catch (err) {
    // Fail open: with {} Claude gets the original output.
    process.stderr.write(`bash-output-budget-hook: ${err instanceof Error ? err.message : String(err)}\n`);
  }
  process.stdout.write(JSON.stringify(output) + "\n");
});
