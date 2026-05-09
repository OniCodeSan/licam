/**
 * Plain-text logger with consistent indentation. The bootstrap output is the
 * first thing operators see; we want it to look intentional, not
 * Node.js-default-console-log spaghetti.
 */
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';

const isTty = process.stdout.isTTY;
const c = (code: string, s: string): string => (isTty ? `${code}${s}${RESET}` : s);

export const log = {
  step(label: string): void {
    process.stdout.write(`${c(CYAN, '[bootstrap]')} ${label}\n`);
  },
  ok(label: string): void {
    process.stdout.write(`${c(CYAN, '[bootstrap]')} ${c(GREEN, '✓')} ${label}\n`);
  },
  warn(label: string): void {
    process.stdout.write(`${c(CYAN, '[bootstrap]')} ${c(YELLOW, '⚠')} ${label}\n`);
  },
  fail(label: string): void {
    process.stderr.write(`${c(CYAN, '[bootstrap]')} ${c(RED, '✗')} ${label}\n`);
  },
  detail(label: string): void {
    process.stdout.write(`            ${c(DIM, label)}\n`);
  },
  banner(lines: string[]): void {
    process.stdout.write('\n');
    for (const line of lines) process.stdout.write(`  ${line}\n`);
    process.stdout.write('\n');
  },
};
