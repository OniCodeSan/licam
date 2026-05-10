/**
 * Chaos harness logger. Same shape as bootstrap so output reads
 * consistently across the operational tooling.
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
    process.stdout.write(`${c(CYAN, '[chaos]')} ${label}\n`);
  },
  ok(label: string): void {
    process.stdout.write(`${c(CYAN, '[chaos]')} ${c(GREEN, '✓')} ${label}\n`);
  },
  warn(label: string): void {
    process.stdout.write(`${c(CYAN, '[chaos]')} ${c(YELLOW, '⚠')} ${label}\n`);
  },
  fail(label: string): void {
    process.stderr.write(`${c(CYAN, '[chaos]')} ${c(RED, '✗')} ${label}\n`);
  },
  detail(label: string): void {
    process.stdout.write(`         ${c(DIM, label)}\n`);
  },
};
