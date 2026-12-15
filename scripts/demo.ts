// Pipes a hook input file through the built command hook (dist/src/cli.js) and prints the JSON it returns.
// Usage: node dist/scripts/demo.js fixtures/hook-input-npm-test.json
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const file = process.argv[2];
if (!file) throw new Error("usage: npm run demo -- <hook-input.json>");
const input = readFileSync(file, "utf8");

// Keep the saved full output inside this folder for the demo, unless BASH_OUTPUT_DIR is already set.
const env = { ...process.env, BASH_OUTPUT_DIR: process.env.BASH_OUTPUT_DIR ?? join(root, ".tmp", "saved-output") };
const hook = spawnSync(process.execPath, [join(root, "dist", "src", "cli.js")], { input, env, encoding: "utf8" });
if (hook.status !== 0) throw new Error(`hook exited ${hook.status}: ${hook.stderr}`);

const output = JSON.parse(hook.stdout);
console.log(JSON.stringify(output, null, 2));

const before = JSON.parse(input).tool_response;
const after = output.hookSpecificOutput?.updatedToolOutput;
const size = (r: { stdout: string; stderr: string }) => r.stdout.length + r.stderr.length;
console.log(
  after
    ? `\n${size(before)} chars in, ${size(after)} chars out. updatedToolOutput.stdout as Claude would see it:\n\n${after.stdout}`
    : "\nHook returned {}: the original output passes through unchanged.",
);
