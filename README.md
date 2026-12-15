# bash-output-budget-hook

A Claude Code `PostToolUse` hook that caps Bash output at 2000 characters (`BASH_OUTPUT_BUDGET`). Over budget, it returns `updatedToolOutput` in the documented Bash shape `{stdout, stderr, interrupted, isImage}`: first lines, last lines, error-pattern lines that fit, and `[N lines omitted: a-b]` markers. The full stream is saved to a file (`BASH_OUTPUT_DIR`, default OS temp dir) named on the last line. Under budget it returns `{}`.

Built on the [hooks reference](https://code.claude.com/docs/en/hooks) and the [Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) (`postToolUseHook` in `src/hook.ts`). Prompted by [claude-code#116934](https://github.com/anthropics/claude-code/issues/116934); a mitigation, not a fix for its cause.

```sh
npm install && npm run bench
npm run demo -- fixtures/hook-input-npm-test.json
npm test
```

`bench` runs four strategies at one budget over sample data: real `npm test`, `tsc`, `npm install` and `git log` (scripted history) output captured from `fixture-project/` by `npm run capture`, must-keep lines marked beforehand. Totals:

| strategy | must-keep lines kept |
|---|---|
| prefix cut | 12/18 |
| suffix cut | 8/18 |
| head+tail | 14/18 |
| head+tail+errors (this hook) | 13/18 |

To try it: `npm run build`, then in `.claude/settings.json`:

```json
{
  "hooks": {
    "PostToolUse": [{ "matcher": "Bash",
      "hooks": [{ "type": "command", "command": "node /path/to/bash-output-budget-hook/dist/src/cli.js" }] }]
  }
}
```

## Rough edges

- Per the docs, a non-zero exit is a failed call (`PostToolUseFailure`, which can't replace output), so only commands exiting 0 are rewritten. Hence the npm-test sample's `; echo "exit code: $?"`.
- Head+tail wins on npm-test: the failure's location and values match no pattern. Next: keep a few lines after each match.
- I wrote both patterns and marks; treat this as a sanity check.
- Unconfirmed: minimum Claude Code version; whether `tool_response` holds full output for huge results. Telemetry keeps the original. PowerShell not handled. Saved files are never deleted.
