// Maintainer script: runs real commands against fixture-project/ and writes fixtures/*.json.
// Needs network (npm install) and git. The fixtures are committed, so `npm run bench` and `npm test` don't need it.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const project = join(root, "fixture-project");
const fixturesDir = join(root, "fixtures");
// Run commands the way the Bash tool does: through bash (Git Bash on Windows).
const shell = process.platform === "win32" ? (process.env.SHELL ?? "bash") : "/bin/bash";

// Replace this checkout's path and the home directory, in every spelling a Windows or POSIX tool prints.
function sanitize(text: string): string {
  let out = text.replace(/\r\n/g, "\n");
  for (const [path, label] of [[root, "<repo>"], [homedir(), "~"]]) {
    const fwd = path.replace(/\\/g, "/");
    const msys = fwd.replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
    const escaped = path.replace(/\\/g, "\\\\"); // as printed inside quoted strings (TAP YAML, JSON)
    for (const p of new Set([escaped, path, fwd, msys])) {
      out = out.replace(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), label);
    }
  }
  return out;
}

function run(command: string, cwd: string, env: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync(shell, ["-c", command], { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return { exitCode: r.status ?? -1, stdout: sanitize(r.stdout), stderr: sanitize(r.stderr) };
}

// A throwaway repo with a scripted history (sample data) for the `git log` fixture.
function makeSampleRepo(): string {
  const repo = join(root, ".capture-tmp", "sample-repo");
  rmSync(repo, { recursive: true, force: true });
  mkdirSync(repo, { recursive: true });
  const history = readFileSync(join(root, "fixtures", "sample-git-history.txt"), "utf8").trim().split("\n");
  const git = (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const r = spawnSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: repo, env: { ...process.env, ...env } });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  };
  git(["init", "-q", "-b", "main"]);
  history.forEach((line, i) => {
    const [file, subject, body] = line.split(" | ");
    const path = join(repo, file);
    mkdirSync(resolve(path, ".."), { recursive: true });
    writeFileSync(path, `${existsSync(path) ? readFileSync(path, "utf8") : ""}${subject}\n`);
    const date = new Date(Date.UTC(2026, 2, 2, 9) + i * 19 * 3600 * 1000).toISOString();
    const who = { NAME: "Sample Dev", EMAIL: "dev@example.com" };
    git(["add", "-A"]);
    git(["commit", "-q", "-m", subject, ...(body ? ["-m", body.replace(/\\n/g, "\n")] : [])], {
      GIT_AUTHOR_NAME: who.NAME, GIT_AUTHOR_EMAIL: who.EMAIL, GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_NAME: who.NAME, GIT_COMMITTER_EMAIL: who.EMAIL, GIT_COMMITTER_DATE: date,
    });
  });
  return repo;
}

const captures: { name: string; command: string; cwd: () => string }[] = [
  { name: "npm-install", command: "npm install", cwd: () => (rmSync(join(project, "node_modules"), { recursive: true, force: true }), project) },
  // `; echo` makes the command exit 0. Per the hooks docs a non-zero exit is a failed call, which fires
  // PostToolUseFailure instead of PostToolUse.
  { name: "npm-test", command: 'npm test; echo "exit code: $?"', cwd: () => project },
  { name: "tsc", command: "npx tsc -p .", cwd: () => project },
  { name: "git-log", command: "git log", cwd: makeSampleRepo },
];

mkdirSync(fixturesDir, { recursive: true });
for (const c of captures) {
  const file = join(fixturesDir, `${c.name}.json`);
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const result = run(c.command, c.cwd());
  const fixture = {
    name: c.name,
    note: "Sample data: real output of `command`, run by scripts/capture.ts against fixture-project/ (git-log: a scripted sample history). Local paths replaced with <repo> and ~.",
    command: c.command,
    ...result,
    mustKeep: previous.mustKeep ?? [],
  };
  writeFileSync(file, JSON.stringify(fixture, null, 2) + "\n");
  console.log(`${c.name}: exit ${result.exitCode}, ${result.stdout.length} + ${result.stderr.length} chars`);

  if (c.name === "npm-test") {
    // Sample PostToolUse input in the documented shape, for `npm run demo`.
    const hookInput = {
      session_id: "sample-session",
      transcript_path: "~/.claude/projects/sample/sample-session.jsonl",
      cwd: "<repo>/fixture-project",
      permission_mode: "default",
      hook_event_name: "PostToolUse",
      tool_name: "Bash",
      tool_input: { command: c.command, description: "Run test suite" },
      tool_response: { stdout: result.stdout, stderr: result.stderr, interrupted: false, isImage: false },
      tool_use_id: "toolu_sample_npm_test",
    };
    writeFileSync(join(fixturesDir, "hook-input-npm-test.json"), JSON.stringify(hookInput, null, 2) + "\n");
  }
}
rmSync(join(root, ".capture-tmp"), { recursive: true, force: true });
