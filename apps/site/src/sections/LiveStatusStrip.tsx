/**
 * Subscribes to the simulator and renders the StatusStrip just below the
 * hero. We split the subscribe/render so the strip can be reused on
 * subpages without paying for a fresh simulator instance.
 */
import { useEffect, useState } from 'react';
import { StatusStrip } from '../components/runtime/StatusStrip';
import { createSimulator, type SimulatorState } from '../lib/simulator';

export function LiveStatusStrip(): JSX.Element {
  const [state, setState] = useState<SimulatorState | null>(null);

  useEffect(() => {
    // Different seed than the hero so the page doesn't look in-lockstep.
    const sim = createSimulator({ seed: 0xb2b2b2, intervalMs: 3_000 });
    const unsub = sim.subscribe(setState);
    return () => {
      unsub();
      sim.destroy();
    };
  }, []);

  if (!state) {
    // Static placeholder so the layout doesn't shift.
    return <div className="border-y border-line bg-bg-1/40 h-12" aria-hidden="true" />;
  }
  return <StatusStrip beacons={state.beacons} />;
}
