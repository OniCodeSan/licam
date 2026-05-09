import { Button } from '../components/design/Button';

export function NotFound(): JSX.Element {
  return (
    <div className="max-w-page mx-auto px-5 md:px-7 py-24 text-center">
      <div className="font-mono text-micro uppercase tracking-wide text-err">404 · NOT FOUND</div>
      <h1 className="mt-4 text-display text-fg font-medium tracking-tight-2">
        That route isn't part of the runtime.
      </h1>
      <p className="mt-3 text-fg-2 max-w-prose mx-auto">Pick somewhere to go.</p>
      <div className="mt-8 flex items-center justify-center gap-3">
        <Button variant="primary" asLink href="#/">
          Home
        </Button>
        <Button variant="secondary" asLink href="#/docs">
          Docs
        </Button>
      </div>
    </div>
  );
}
