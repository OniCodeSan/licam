/**
 * Licam chaos harness — picks a scenario, runs it, prints a report,
 * exits with 0 on pass / 1 on fail.
 *
 *   pnpm --filter @licam/loadtest-chaos dev -- --scenario=reconnect-storm
 *   pnpm --filter @licam/loadtest-chaos dev -- --scenario=redis-restart
 *   pnpm --filter @licam/loadtest-chaos dev -- --scenario=worker-kill
 *   pnpm --filter @licam/loadtest-chaos dev -- --scenario=ws-flap
 *   pnpm --filter @licam/loadtest-chaos dev -- --scenario=all
 *
 * Reads .demo.json (from `pnpm seed:demo`) to find the workspace +
 * api key + room. All env-var overrides are honored.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { log } from './log.js';
import { ScenarioMetrics } from './metrics.js';
import { reconnectStorm } from './scenarios/reconnect-storm.js';
import { redisRestart } from './scenarios/redis-restart.js';
import { workerKill } from './scenarios/worker-kill.js';
import { wsFlap } from './scenarios/ws-flap.js';
import type { Scenario, ScenarioReport } from './scenarios/types.js';

const SCENARIOS: Record<string, Scenario> = {
  [reconnectStorm.key]: reconnectStorm,
  [redisRestart.key]: redisRestart,
  [workerKill.key]: workerKill,
  [wsFlap.key]: wsFlap,
};

interface Cli {
  apiBase: string;
  apiKey: string;
  roomId: string;
  scenario: string;
  durationSeconds: number;
  reportDir: string;
}

interface DemoState {
  apiBase: string;
  apiKey?: string;
  apiKeyRaw?: string;
  roomId: string;
}

function loadDemoState(): DemoState | null {
  try {
    return JSON.parse(readFileSync(resolve(process.cwd(), '.demo.json'), 'utf8')) as DemoState;
  } catch {
    return null;
  }
}

function parseCli(): Cli {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    strict: false,
    options: {
      'api-base': { type: 'string' },
      'api-key': { type: 'string' },
      'room-id': { type: 'string' },
      scenario: { type: 'string' },
      duration: { type: 'string' },
      'report-dir': { type: 'string' },
    },
  });
  const state = loadDemoState();
  const apiBase = (values['api-base'] as string) ?? process.env.LICAM_API_BASE ?? state?.apiBase;
  const apiKey =
    (values['api-key'] as string) ?? process.env.LICAM_API_KEY ?? state?.apiKey ?? state?.apiKeyRaw;
  const roomId = (values['room-id'] as string) ?? process.env.LICAM_ROOM_ID ?? state?.roomId;
  if (!apiBase || !apiKey || !roomId) {
    log.fail('missing demo config — run `pnpm seed:demo` or pass --api-base --api-key --room-id');
    process.exit(2);
  }
  return {
    apiBase,
    apiKey,
    roomId,
    scenario: (values.scenario as string) ?? 'reconnect-storm',
    durationSeconds: Number.parseInt((values.duration as string) ?? '60', 10),
    reportDir: (values['report-dir'] as string) ?? 'apps/loadtest-chaos/reports',
  };
}

async function runOne(scenario: Scenario, cli: Cli): Promise<ScenarioReport> {
  log.step(`scenario: ${scenario.key} — ${scenario.description}`);
  const metrics = new ScenarioMetrics();
  const report = await scenario.run({
    apiBase: cli.apiBase,
    apiKey: cli.apiKey,
    roomId: cli.roomId,
    metrics,
    durationSeconds: cli.durationSeconds,
  });
  if (report.passed) log.ok(`PASS  ${report.summary}`);
  else log.fail(`FAIL  ${report.summary}`);
  for (const o of report.observations) log.detail(o);
  return report;
}

async function main(): Promise<void> {
  const cli = parseCli();
  const targets: Scenario[] =
    cli.scenario === 'all' ? Object.values(SCENARIOS) : [SCENARIOS[cli.scenario]!];
  if (!targets[0]) {
    log.fail(`unknown scenario: ${cli.scenario}`);
    log.detail(`known: ${Object.keys(SCENARIOS).join(', ')}, all`);
    process.exit(2);
  }

  const reports: ScenarioReport[] = [];
  for (const s of targets) {
    reports.push(await runOne(s, cli));
  }

  // Write a markdown report.
  mkdirSync(resolve(process.cwd(), cli.reportDir), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const path = resolve(process.cwd(), cli.reportDir, `${stamp}.md`);
  writeFileSync(path, renderMarkdown(reports));
  log.ok(`report written: ${path}`);

  const allPassed = reports.every((r) => r.passed);
  process.exit(allPassed ? 0 : 1);
}

function renderMarkdown(reports: ScenarioReport[]): string {
  const lines: string[] = [];
  lines.push(`# Chaos report — ${new Date().toISOString()}`);
  lines.push('');
  for (const r of reports) {
    lines.push(`## ${r.scenario} — ${r.passed ? '✅ pass' : '❌ fail'}`);
    lines.push('');
    lines.push(`**${r.summary}**`);
    lines.push('');
    lines.push('### observations');
    for (const o of r.observations) lines.push(`- ${o}`);
    lines.push('');
    lines.push('### metrics');
    lines.push('```json');
    lines.push(JSON.stringify(r.metrics, null, 2));
    lines.push('```');
    if (r.notes) {
      lines.push('### notes');
      lines.push('```json');
      lines.push(JSON.stringify(r.notes, null, 2));
      lines.push('```');
    }
    lines.push('');
  }
  return lines.join('\n');
}

main().catch((err) => {
  log.fail(`harness crashed: ${(err as Error).message}`);
  process.exit(1);
});
