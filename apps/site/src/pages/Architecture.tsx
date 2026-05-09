/**
 * Standalone architecture explorer. Reuses the homepage Architecture
 * section + a longer explanatory column.
 */
import { Architecture } from '../sections/Architecture';

export function ArchitecturePage(): JSX.Element {
  return (
    <div>
      <header className="max-w-page mx-auto px-5 md:px-7 pt-12 pb-4">
        <div className="font-mono text-micro uppercase tracking-wide text-ok">ARCHITECTURE</div>
        <h1 className="mt-3 text-h1 md:text-display text-fg font-medium tracking-tight-2 max-w-prose">
          Three planes. One contract.
        </h1>
        <p className="mt-4 text-fg-2 max-w-prose">
          Every box on the diagram below is documented. The runtime layer is the surface customers
          integrate with; the foundation layer is the bundled implementation. Clicking through goes
          to the doc that owns the contract.
        </p>
      </header>
      <Architecture />
      <div className="max-w-page mx-auto px-5 md:px-7 mt-12 grid md:grid-cols-2 gap-6">
        <ContractCard
          title="Stable wire contract"
          body="Customer-visible events have versioned envelopes. Adding fields is non-breaking; removing them is. See 17-customer-event-model."
          slug="17-customer-event-model"
        />
        <ContractCard
          title="Idempotent everywhere"
          body="Chat (clientMessageId), recordings (clientEgressId), webhooks (event_id). Retries are the same as first attempts."
          slug="01-event-lifecycle"
        />
        <ContractCard
          title="Replayable"
          body="Events live in events.event_log forever. Operators can replay any event by id, the worker dedupes on the unique constraint."
          slug="16-admin-and-recovery"
        />
        <ContractCard
          title="Observability first-class"
          body="/system/status structured snapshot, prom-client metrics, room timeline, reconnect diagnostics."
          slug="11-stability-and-chaos"
        />
      </div>
    </div>
  );
}

function ContractCard({
  title,
  body,
  slug,
}: {
  title: string;
  body: string;
  slug: string;
}): JSX.Element {
  return (
    <a href={`#/docs/${slug}`} className="surface p-5 hover:bg-bg-2 transition-colors block">
      <div className="font-mono text-micro uppercase tracking-wide text-fg-3">{slug}</div>
      <div className="mt-1.5 text-h2 text-fg font-medium">{title}</div>
      <p className="mt-2 text-fg-2 text-small">{body}</p>
    </a>
  );
}
