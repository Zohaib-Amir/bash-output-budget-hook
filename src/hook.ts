// PostToolUse hook logic shared by the command-line entrypoint (cli.ts) and the Agent SDK callback below.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookCallback, SyncHookJSONOutput } from "@anthropic-ai/claude-agent-sdk";
import type { BashOutput } from "@anthropic-ai/claude-agent-sdk/sdk-tools";
import { keepHeadTailErrors, splitBudget } from "./truncate.js";

export const DEFAULT_BUDGET = 2000;

export interface HookConfig {
  /** Max characters of stdout + stderr passed on to Claude. */
  budget: number;
  /** Directory for the full output of truncated streams. */
  outputDir: string;
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): HookConfig {
  const budget = Number(env.BASH_OUTPUT_BUDGET);
  return {
    budget: Number.isInteger(budget) && budget > 0 ? budget : DEFAULT_BUDGET,
    outputDir: env.BASH_OUTPUT_DIR || join(tmpdir(), "bash-output-budget-hook"),
  };
}

/** The documented Bash output shape that `updatedToolOutput` must match. */
export type BashToolOutput = Pick<BashOutput, "stdout" | "stderr" | "interrupted"> & { isImage: boolean };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fileId(toolUseId: unknown): string {
  const id = typeof toolUseId === "string" ? toolUseId.replace(/[^A-Za-z0-9_-]/g, "_") : "";
  return id || `bash-${Date.now()}-${process.pid}`;
}

/**
 * Take a PostToolUse hook input and return the hook's JSON output. Returns {} (the original output goes to
 * Claude unchanged) unless this is a Bash result whose stdout + stderr is over the budget.
 */
export function budgetBashOutput(input: unknown, config: HookConfig): SyncHookJSONOutput {
  if (!isRecord(input) || input.hook_event_name !== "PostToolUse" || input.tool_name !== "Bash") return {};
  const res = input.tool_response;
  // Failed calls send a plain string; images are left alone.
  if (!isRecord(res) || typeof res.stdout !== "string" || typeof res.stderr !== "string" || res.isImage === true) {
    return {};
  }
  const { stdout, stderr } = res;
  if (stdout.length + stderr.length <= config.budget) return {};

  const [stdoutBudget, stderrBudget] = splitBudget(stdout.length, stderr.length, config.budget);
  const id = fileId(input.tool_use_id);
  const shrink = (text: string, budget: number, stream: "stdout" | "stderr") => {
    if (text.length <= budget) return text;
    const savedPath = join(config.outputDir, `${id}.${stream}.txt`);
    mkdirSync(config.outputDir, { recursive: true });
    writeFileSync(savedPath, text, "utf8");
    return keepHeadTailErrors(text, { budget, savedPath, streamName: stream });
  };

  const updatedToolOutput: BashToolOutput = {
    stdout: shrink(stdout, stdoutBudget, "stdout"),
    stderr: shrink(stderr, stderrBudget, "stderr"),
    interrupted: res.interrupted === true,
    isImage: false,
  };
  return { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput } };
}

/**
 * Agent SDK callback: `query({ prompt, options: { hooks: { PostToolUse: [{ matcher: "Bash", hooks: [postToolUseHook] }] } } })`.
 * Reads BASH_OUTPUT_BUDGET and BASH_OUTPUT_DIR from the environment, like the command hook.
 */
export const postToolUseHook: HookCallback = async (input) => budgetBashOutput(input, configFromEnv());
