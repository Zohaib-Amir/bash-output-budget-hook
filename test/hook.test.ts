import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { budgetBashOutput, postToolUseHook, type HookConfig } from "../src/hook.js";
import { keepHeadTailErrors } from "../src/truncate.js";
import { applyStrategy, loadFixture, mustKeepRetained } from "../scripts/bench.js";

const root = resolve(import.meta.dirname, "../..");
const cliPath = join(root, "dist", "src", "cli.js");
const outputDir = join(root, ".tmp", "test-output");
const config: HookConfig = { budget: 2000, outputDir };
test.after(() => rmSync(outputDir, { recursive: true, force: true }));

function bashInput(stdout: string, stderr = "") {
  return {
    session_id: "test-session",
    transcript_path: "/tmp/transcript.jsonl",
    cwd: "/tmp/project",
    hook_event_name: "PostToolUse",
    tool_name: "Bash",
    tool_input: { command: "make" },
    tool_response: { stdout, stderr, interrupted: false, isImage: false },
    tool_use_id: "toolu_test_1",
  };
}

type Updated = { hookSpecificOutput: { hookEventName: string; updatedToolOutput: Record<string, unknown> & { stdout: string; stderr: string } } };

const noisy = (n: number, at: number, line: string) =>
  Array.from({ length: n }, (_, i) => (i === at ? line : `step ${i}: compiled module ${i} in 12ms`)).join("\n");

test("under budget: returns {} so the original output passes through", () => {
  assert.deepEqual(budgetBashOutput(bashInput("ok\n", "warn: something\n"), config), {});
});

test("not a Bash result, a failed call, or an image: returns {}", () => {
  const big = "x".repeat(5000);
  assert.deepEqual(budgetBashOutput({ ...bashInput(big), tool_name: "Read" }, config), {});
  assert.deepEqual(budgetBashOutput({ ...bashInput(big), tool_response: `Exit code 1\n${big}` }, config), {});
  assert.deepEqual(budgetBashOutput({ ...bashInput(big), tool_response: { stdout: big, stderr: "", interrupted: false, isImage: true } }, config), {});
});

test("over budget: updatedToolOutput has exactly the documented Bash shape and fits the budget", () => {
  const input = bashInput(noisy(400, 200, "x"), noisy(300, 10, "y"));
  input.tool_response.interrupted = true;
  const { hookSpecificOutput } = budgetBashOutput(input, config) as Updated;
  assert.equal(hookSpecificOutput.hookEventName, "PostToolUse");
  const u = hookSpecificOutput.updatedToolOutput;
  assert.deepEqual(Object.keys(u).sort(), ["interrupted", "isImage", "stderr", "stdout"]);
  assert.equal(typeof u.stdout, "string");
  assert.equal(typeof u.stderr, "string");
  assert.equal(u.interrupted, true);
  assert.equal(u.isImage, false);
  assert.ok(u.stdout.length + u.stderr.length <= config.budget);
});

test("keeps an error line from the middle, plus head, tail and omitted-line counts", () => {
  const error = "src/db.ts:88: error: connection refused (ECONNREFUSED 127.0.0.1:5432)";
  const out = budgetBashOutput(bashInput(noisy(1000, 500, error)), config) as Updated;
  const lines = out.hookSpecificOutput.updatedToolOutput.stdout.split("\n");
  assert.ok(lines.includes(error));
  assert.ok(lines.includes("step 0: compiled module 0 in 12ms"), "keeps the head");
  assert.ok(lines.includes("step 999: compiled module 999 in 12ms"), "keeps the tail");
  assert.ok(lines.some((l) => /^\.\.\. \[\d+ lines omitted: \d+-\d+\] \.\.\.$/.test(l)));
});

test("saves the full output to the file named in the footer", () => {
  const stdout = noisy(1000, 500, "FAIL test/a.test.js");
  const out = budgetBashOutput(bashInput(stdout), config) as Updated;
  const footer = out.hookSpecificOutput.updatedToolOutput.stdout.split("\n").at(-1)!;
  const path = footer.match(/: (\S+\.stdout\.txt)\]$/)?.[1];
  assert.equal(path, join(outputDir, "toolu_test_1.stdout.txt"), footer);
  assert.equal(readFileSync(path, "utf8"), stdout);
});

test("omitted-line ranges match line numbers in the saved file", () => {
  const all = noisy(300, 150, "fatal: bad object HEAD").split("\n");
  const kept = keepHeadTailErrors(all.join("\n"), { budget: 1500 }).split("\n");
  let gaps = 0;
  kept.forEach((line, i) => {
    const m = line.match(/^\.\.\. \[(\d+) lines? omitted: (\d+)-(\d+)\] \.\.\.$/);
    if (!m) return;
    const [n, from, to] = m.slice(1).map(Number);
    assert.equal(to - from + 1, n);
    assert.equal(kept[i - 1], all[from - 2], "line before the gap");
    assert.equal(kept[i + 1], all[to], "line after the gap");
    gaps++;
  });
  assert.equal(gaps, 2, "one gap on each side of the kept error line");
});

test("when error lines don't all fit, the footer says how many were left out", () => {
  const text = Array.from({ length: 400 }, (_, i) => `src/file${i}.ts(1,1): error TS2322: Type 'number' is not assignable`).join("\n");
  const out = keepHeadTailErrors(text, { budget: 2000 });
  assert.ok(out.length <= 2000);
  assert.match(out.split("\n").at(-1)!, /showing \d+ of 400 lines, \d+ more error-pattern lines omitted/);
});

test("a single huge line still produces output within budget", () => {
  const text = keepHeadTailErrors(JSON.stringify({ data: "x".repeat(50_000) }), { budget: 2000, savedPath: "/tmp/x.txt" });
  assert.ok(text.length <= 2000);
  assert.ok(text.length > 300);
});

test("command entrypoint and Agent SDK callback return what budgetBashOutput returns", async () => {
  const input = JSON.parse(readFileSync(join(root, "fixtures", "hook-input-npm-test.json"), "utf8"));
  const env = { BASH_OUTPUT_DIR: outputDir, BASH_OUTPUT_BUDGET: String(config.budget) };
  const cli = spawnSync(process.execPath, [cliPath], { input: JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(cli.status, 0);
  const expected = budgetBashOutput(input, config);
  assert.ok("hookSpecificOutput" in expected);
  assert.deepEqual(JSON.parse(cli.stdout), expected);

  Object.assign(process.env, env);
  try {
    assert.deepEqual(await postToolUseHook(input, input.tool_use_id, { signal: new AbortController().signal }), expected);
  } finally {
    delete process.env.BASH_OUTPUT_DIR;
    delete process.env.BASH_OUTPUT_BUDGET;
  }
  assert.ok(existsSync(join(outputDir, "toolu_sample_npm_test.stdout.txt")));
});

test("command entrypoint fails open on bad input", () => {
  const cli = spawnSync(process.execPath, [cliPath], { input: "not json", encoding: "utf8" });
  assert.equal(cli.status, 0);
  assert.equal(cli.stdout.trim(), "{}");
});

test("captured npm test output: the failing test line and the summary survive at 2000 chars", () => {
  const f = loadFixture("npm-test");
  const out = applyStrategy(f, "head+tail+errors", 2000).stdout.split("\n");
  assert.ok(out.includes("    not ok 6 - 6 notebooks are not a bulk order"));
  assert.ok(out.includes("# fail 1"));
  // Sanity check on the marks: with no budget pressure every one of them is found.
  assert.equal(mustKeepRetained(f, applyStrategy(f, "head+tail+errors", 1e9)), f.mustKeep.length);
});
