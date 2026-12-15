// Runs four truncation strategies at the same budget over the captured fixtures and reports, per fixture,
// how many characters each keeps and how many of the marked must-keep lines survive intact.
// Usage: node dist/scripts/bench.js [--budget N]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_BUDGET } from "../src/hook.js";
import { keepHeadTailErrors, splitBudget } from "../src/truncate.js";

type Stream = "stdout" | "stderr";
interface Fixture {
  name: string;
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  mustKeep: { stream: Stream; contains: string }[];
}

const root = resolve(import.meta.dirname, "../..");
export const FIXTURES = ["npm-test", "tsc", "npm-install", "git-log"];

const CUT = "\n...\n";
export const STRATEGIES: Record<string, (text: string, budget: number, stream: Stream) => string> = {
  "prefix cut": (t, b) => t.slice(0, b),
  "suffix cut": (t, b) => t.slice(t.length - b),
  "head+tail": (t, b) => {
    const head = Math.floor((b - CUT.length) / 2);
    return t.slice(0, head) + CUT + t.slice(t.length - (b - CUT.length - head));
  },
  // Same function and footer the hook uses. The path is a fixed placeholder (nothing is written) so results
  // don't depend on the machine's temp directory.
  "head+tail+errors": (t, b, s) =>
    keepHeadTailErrors(t, { budget: b, streamName: s, savedPath: `/tmp/bash-output-budget-hook/toolu_01AbCdEfGhIjKlMnOpQrStUv.${s}.txt` }),
};

export function loadFixture(name: string): Fixture {
  return JSON.parse(readFileSync(join(root, "fixtures", `${name}.json`), "utf8"));
}

/** Apply one strategy the way the hook does: split the budget across streams, leave fitting streams alone. */
export function applyStrategy(f: Fixture, strategy: string, budget: number): Record<Stream, string> {
  const budgets = splitBudget(f.stdout.length, f.stderr.length, budget);
  const fn = STRATEGIES[strategy];
  const cut = (s: Stream, b: number) => (f[s].length <= b ? f[s] : fn(f[s], b, s));
  return { stdout: cut("stdout", budgets[0]), stderr: cut("stderr", budgets[1]) };
}

/** A must-keep line survives only if it appears whole, as its own line, in the output. */
export function mustKeepRetained(f: Fixture, out: Record<Stream, string>): number {
  let kept = 0;
  for (const m of f.mustKeep) {
    const matches = f[m.stream].split("\n").filter((l) => l.includes(m.contains));
    if (matches.length !== 1) throw new Error(`${f.name}: mark "${m.contains}" matches ${matches.length} lines, expected 1`);
    if (out[m.stream].split("\n").includes(matches[0])) kept++;
  }
  return kept;
}

function main() {
  const i = process.argv.indexOf("--budget");
  const budget = i > 0 ? Number(process.argv[i + 1]) : DEFAULT_BUDGET;
  if (!Number.isInteger(budget) || budget <= 0) throw new Error("--budget must be a positive integer");

  console.log(`Budget: ${budget} chars of stdout + stderr per command. Fixtures are sample data (see fixtures/*.json "note").\n`);
  console.log("| fixture | exit | original chars | strategy | chars kept | must-keep lines kept |");
  console.log("|---|---|---|---|---|---|");
  const totals: Record<string, number> = {};
  let marks = 0;
  for (const name of FIXTURES) {
    const f = loadFixture(name);
    const original = f.stdout.length + f.stderr.length;
    marks += f.mustKeep.length;
    for (const strategy of Object.keys(STRATEGIES)) {
      const out = applyStrategy(f, strategy, budget);
      const kept = mustKeepRetained(f, out);
      totals[strategy] = (totals[strategy] ?? 0) + kept;
      const chars = out.stdout.length + out.stderr.length;
      const note = original <= budget ? " (under budget, unchanged)" : "";
      console.log(`| ${name} | ${f.exitCode} | ${original} | ${strategy} | ${chars}${note} | ${kept}/${f.mustKeep.length} |`);
    }
  }
  console.log("\n| strategy | must-keep lines kept, all fixtures |");
  console.log("|---|---|");
  for (const [strategy, kept] of Object.entries(totals)) console.log(`| ${strategy} | ${kept}/${marks} |`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) main();
