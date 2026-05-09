/**
 * Three-column footer with an OPERATIONAL pill at the bottom — the same
 * shape we use in product, deliberately, to signal "this is one runtime."
 */
import { Beacon } from '../design/Beacon';

const COLUMNS: { heading: string; links: { label: string; href: string }[] }[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Docs', href: '#/docs' },
      { label: 'Architecture', href: '#/architecture' },
      { label: 'Examples', href: '#/examples' },
      { label: 'Deployment', href: '#/deployment' },
    ],
  },
  {
    heading: 'Developers',
    links: [
      { label: 'GitHub', href: 'https://github.com/OniCodeSan/licam' },
      { label: 'SDK', href: '#/docs/sdk-js' },
      { label: 'Integrations', href: '#/examples?type=integration' },
      { label: 'Docker', href: '#/docs/07-docker-topology' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'Roadmap', href: '#/changelog' },
      { label: 'Changelog', href: '#/changelog' },
      { label: 'Status', href: '#/status' },
    ],
  },
];

export function Footer(): JSX.Element {
  return (
    <footer className="border-t border-line mt-24">
      <div className="max-w-page mx-auto px-5 md:px-7 py-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
          <div className="col-span-2 md:col-span-1">
            <div className="flex items-center gap-2">
              <span className="font-medium tracking-tight-2">licam</span>
            </div>
            <p className="mt-3 text-fg-3 text-small max-w-xs">
              Embedded realtime infrastructure for business applications.
            </p>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.heading}>
              <div className="text-micro uppercase tracking-wide text-fg-3 mb-3">{col.heading}</div>
              <ul className="space-y-2 text-small">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} className="text-fg-2 hover:text-fg transition-colors">
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="hr mt-12" />
        <div className="mt-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-small text-fg-3">
          <span>© {new Date().getFullYear()} Licam · v0.6.0</span>
          <span className="inline-flex items-center gap-2 font-mono text-micro">
            <Beacon status="ok" size="sm" />
            <span className="uppercase tracking-wide">all systems operational</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
