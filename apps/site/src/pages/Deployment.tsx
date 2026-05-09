/**
 * Standalone deployment-modes page. Re-uses the homepage section + a
 * full comparison table.
 */
import { DeploymentModes } from '../sections/DeploymentModes';

const ROWS: { dim: string; cloud: string; hybrid: string; selfHosted: string }[] = [
  { dim: 'Control plane runner', cloud: 'Aurora', hybrid: 'Aurora', selfHosted: 'Customer' },
  { dim: 'Media engine runner', cloud: 'Aurora', hybrid: 'Customer', selfHosted: 'Customer' },
  {
    dim: 'Recordings storage',
    cloud: 'Aurora S3',
    hybrid: 'Customer S3',
    selfHosted: 'Customer S3 / MinIO',
  },
  {
    dim: 'Customer data flow',
    cloud: 'Aurora-managed VPC',
    hybrid: 'Aurora API + customer media',
    selfHosted: 'Customer infra only',
  },
  {
    dim: 'Compliance fit',
    cloud: 'SOC 2 (in progress)',
    hybrid: 'Customer-region media',
    selfHosted: 'Customer-owned audit boundary',
  },
  { dim: 'Ops effort', cloud: 'None', hybrid: 'Run LiveKit + S3', selfHosted: 'Full stack' },
  { dim: 'Time to first room', cloud: 'Minutes', hybrid: 'Hours', selfHosted: 'A day' },
  {
    dim: 'Pricing shape',
    cloud: 'Usage-based',
    hybrid: 'Usage + infra fee',
    selfHosted: 'License + support',
  },
];

export function DeploymentPage(): JSX.Element {
  return (
    <div>
      <header className="max-w-page mx-auto px-5 md:px-7 pt-12 pb-2">
        <div className="font-mono text-micro uppercase tracking-wide text-ok">DEPLOYMENT</div>
        <h1 className="mt-3 text-h1 md:text-display text-fg font-medium tracking-tight-2">
          Three modes. Same runtime.
        </h1>
        <p className="mt-4 text-fg-2 max-w-prose">
          Pick by data residency and compliance, not by feature parity. The codebase is the same in
          all three; only the env wiring changes.
        </p>
      </header>

      <DeploymentModes />

      <div className="max-w-page mx-auto px-5 md:px-7 mt-8 mb-16">
        <div className="surface-2 overflow-hidden">
          <table className="w-full text-small">
            <thead>
              <tr className="border-b border-line text-fg-3 font-mono text-micro uppercase tracking-wide">
                <th className="text-left px-4 py-3">Dimension</th>
                <th className="text-left px-4 py-3">Cloud</th>
                <th className="text-left px-4 py-3">Hybrid</th>
                <th className="text-left px-4 py-3">Self-hosted</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.dim} className="border-t border-line">
                  <td className="px-4 py-3 text-fg-2 font-mono text-mono">{r.dim}</td>
                  <td className="px-4 py-3 text-fg">{r.cloud}</td>
                  <td className="px-4 py-3 text-fg">{r.hybrid}</td>
                  <td className="px-4 py-3 text-fg">{r.selfHosted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
