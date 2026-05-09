/**
 * Aurora devbox — local sandbox CLI.
 *
 *   pnpm --filter @aurora/devbox dev sandbox    seed + open everything
 *   pnpm --filter @aurora/devbox activity        synthetic traffic
 *   pnpm --filter @aurora/devbox inspector      webhook inspector on :4040
 */
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const sub = args[0];

const here = new URL('.', import.meta.url).pathname;

function run(file: string, extra: string[] = []) {
  const c = spawn('node', ['--import', 'tsx/esm', `${here}${file}`, ...extra], {
    stdio: 'inherit',
    env: process.env,
  });
  c.on('exit', (code) => process.exit(code ?? 0));
}

switch (sub) {
  case 'activity':
    run('activity-sim.ts', args.slice(1));
    break;
  case 'inspector':
    run('inspector/server.ts', args.slice(1));
    break;
  case 'sandbox':
  case undefined:
    console.log(`Aurora devbox — local sandbox helpers.

usage:
  pnpm --filter @aurora/devbox activity    fake viewers + chat + reactions
  pnpm --filter @aurora/devbox inspector   local webhook receiver on :4040

prerequisites:
  pnpm seed:demo   (creates .demo.json with workspace + api key + room)
`);
    break;
  default:
    console.error(`unknown subcommand: ${sub}`);
    process.exit(2);
}
