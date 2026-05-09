/**
 * Long-scroll homepage — composed of 9 sections + CTA + footer.
 * Each section is a separate component so we can rearrange without touching code.
 */
import { Hero } from '../sections/Hero';
import { LiveStatusStrip } from '../sections/LiveStatusStrip';
import { WhatIsLicam } from '../sections/WhatIsLicam';
import { EmbedFirst } from '../sections/EmbedFirst';
import { OperationalTooling } from '../sections/OperationalTooling';
import { ReferenceApps } from '../sections/ReferenceApps';
import { DeploymentModes } from '../sections/DeploymentModes';
import { PlugAndPlay } from '../sections/PlugAndPlay';
import { Architecture } from '../sections/Architecture';
import { CallToAction } from '../sections/CallToAction';

export function Home(): JSX.Element {
  return (
    <>
      <Hero />
      <LiveStatusStrip />
      <WhatIsLicam />
      <EmbedFirst />
      <OperationalTooling />
      <ReferenceApps />
      <DeploymentModes />
      <PlugAndPlay />
      <Architecture />
      <CallToAction />
    </>
  );
}
