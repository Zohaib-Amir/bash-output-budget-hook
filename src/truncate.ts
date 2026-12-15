// Pure text truncation: no I/O, so the hook, the benchmark and the tests all run this same code.

/** Lines matching any of these are kept from the middle of the output. Case-insensitive substrings on purpose:
 *  "AssertionError", "error TS2322" and "npm error" should all match. */
export const DEFAULT_ERROR_PATTERNS: RegExp[] = [
  /error|exception|fatal|panic|traceback/i,
  /\bfail/i,
  /\bwarn/i,
  /✖|✗|✘|\bnot ok\b/,
];

export interface KeepOptions {
  /** Max characters of the returned text, markers and footer included. */
  budget: number;
  /** Where the full text was saved; shown in the footer so Claude can read it. */
  savedPath?: string;
  /** Label for the footer, e.g. "stdout". */
  streamName?: string;
  patterns?: RegExp[];
  /** Share of the budget reserved for the first and last lines before error lines are picked. */
  headShare?: number;
  tailShare?: number;
}

const lineCost = (line: string) => line.length + 1; // +1 for the newline that joins it

export function gapMarker(from: number, to: number): string {
  const n = to - from + 1;
  return `... [${n} line${n === 1 ? "" : "s"} omitted: ${from}-${to}] ...`;
}

function footer(kept: number, total: number, dropped: number, chars: number, opts: KeepOptions): string {
  const errors = dropped > 0 ? `, ${dropped} more error-pattern lines omitted` : "";
  const where = opts.savedPath ? `; full ${opts.streamName ?? "output"} (${chars} chars): ${opts.savedPath}` : "";
  return `[bash-output-budget-hook: showing ${kept} of ${total} lines${errors}${where}]`;
}

/**
 * Cut `text` to `opts.budget` characters, keeping the first lines, the last lines, every middle line that
 * matches an error pattern (as many as fit, in order), and a marker with the count and line range of
 * each omitted run. Returns the text unchanged if it already fits.
 */
export function keepHeadTailErrors(text: string, opts: KeepOptions): string {
  if (text.length <= opts.budget) return text;
  const raw = text.split("\n");
  if (raw.length > 1 && raw[raw.length - 1] === "") raw.pop(); // so line numbers match the saved file
  const total = raw.length;
  const patterns = opts.patterns ?? DEFAULT_ERROR_PATTERNS;
  // Reserve room for the footer using the widest numbers it can contain.
  const avail = Math.max(0, opts.budget - lineCost(footer(total, total, total, text.length, opts)));

  // A single huge line (minified JS, one-line JSON) would otherwise crowd out everything else.
  const maxLine = Math.max(80, Math.floor(avail / 4));
  const lines = raw.map((l) => (l.length > maxLine ? `${l.slice(0, maxLine)} ... [${l.length - maxLine} chars cut]` : l));

  const keep = new Array<boolean>(total).fill(false);
  // Worst case every kept run is followed by a marker; charge for one marker per kept run as we go.
  const markerCost = lineCost(gapMarker(total, total));
  let used = markerCost; // at least one gap will exist
  const take = (i: number) => {
    keep[i] = true;
    used += lineCost(lines[i]);
  };
  const fits = (i: number, limit: number) => used + lineCost(lines[i]) <= limit;

  let head = 0;
  const headLimit = Math.floor(avail * (opts.headShare ?? 0.25));
  while (head < total && fits(head, headLimit)) take(head++);

  let tail = total - 1;
  const tailLimit = headLimit + Math.floor(avail * (opts.tailShare ?? 0.25));
  while (tail >= head && fits(tail, tailLimit)) take(tail--);

  let dropped = 0;
  for (let i = head; i <= tail; i++) {
    if (!patterns.some((p) => p.test(raw[i]))) continue;
    // A kept middle line can split a gap in two, which costs one more marker.
    if (used + lineCost(lines[i]) + markerCost <= avail) {
      take(i);
      used += markerCost;
    } else {
      dropped++;
    }
  }

  // Split what is left between head and tail, so with no error lines this is plain head+tail.
  const headLimit2 = used + Math.floor((avail - used) / 2);
  while (head <= tail && !keep[head] && fits(head, headLimit2)) take(head++);
  while (tail >= head && !keep[tail] && fits(tail, avail)) take(tail--);
  while (head <= tail && !keep[head] && fits(head, avail)) take(head++);

  const out: string[] = [];
  let kept = 0;
  for (let i = 0; i < total; ) {
    if (keep[i]) {
      out.push(lines[i++]);
      kept++;
      continue;
    }
    const from = i;
    while (i < total && !keep[i]) i++;
    out.push(gapMarker(from + 1, i));
  }
  return `${out.join("\n")}\n${footer(kept, total, dropped, text.length, opts)}`;
}

/**
 * Split one budget between stdout and stderr. A stream that fits in half the budget is kept whole and the
 * other gets the rest; otherwise each gets half.
 */
export function splitBudget(stdoutLen: number, stderrLen: number, budget: number): [number, number] {
  if (stdoutLen + stderrLen <= budget) return [stdoutLen, stderrLen];
  const half = Math.floor(budget / 2);
  if (stderrLen <= half) return [budget - stderrLen, stderrLen];
  if (stdoutLen <= half) return [stdoutLen, budget - stdoutLen];
  return [half, budget - half];
}
