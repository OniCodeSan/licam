/**
 * Tiny docker-cli wrapper. We shell out to `docker` instead of using
 * dockerode because:
 *   - the harness is rarely run; perf is irrelevant
 *   - docker is already a hard dep for `make up`
 *   - shell semantics are easier to debug when a scenario goes sideways
 */
import { spawn } from 'node:child_process';

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export async function docker(args: string[]): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

export async function killContainer(name: string): Promise<void> {
  await docker(['kill', name]);
}

export async function restartContainer(name: string): Promise<void> {
  await docker(['restart', name]);
}

export async function isRunning(name: string): Promise<boolean> {
  const r = await docker(['inspect', '-f', '{{.State.Running}}', name]);
  return r.code === 0 && r.stdout.trim() === 'true';
}
