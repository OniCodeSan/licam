/**
 * Reference application metadata — drives both the homepage grid and the
 * /examples explorer.
 */
export interface ReferenceApp {
  key: string;
  title: string;
  category: 'webinar' | 'lms' | 'support' | 'creator';
  description: string;
  demoHref: string;
  sourceHref: string;
  highlights: string[];
}

export const REFERENCE_APPS: ReferenceApp[] = [
  {
    key: 'webinar',
    title: 'Embedded webinar',
    category: 'webinar',
    description:
      'Branded landing page with registration gate, iframe-embedded room, recording-aware UI.',
    demoHref: 'http://localhost:5180/webinar/',
    sourceHref: 'https://github.com/OniCodeSan/licam/tree/main/examples/webinar',
    highlights: ['registration gate', 'iframe embed', 'recording UI'],
  },
  {
    key: 'lms-classroom',
    title: 'LMS classroom',
    category: 'lms',
    description:
      'Live class with raise-hand, teacher controls (mute all, end class), live roster, and replay.',
    demoHref: 'http://localhost:5180/lms-classroom/',
    sourceHref: 'https://github.com/OniCodeSan/licam/tree/main/examples/lms-classroom',
    highlights: ['raise-hand', 'teacher controls', 'live roster', 'replay'],
  },
  {
    key: 'support-widget',
    title: 'Support widget',
    category: 'support',
    description:
      'Bottom-right launcher → mobile sheet → chat-only embed. Drop into any product page.',
    demoHref: 'http://localhost:5180/support-widget/',
    sourceHref: 'https://github.com/OniCodeSan/licam/tree/main/examples/support-widget',
    highlights: ['launcher', 'mobile sheet', 'chat-only'],
  },
  {
    key: 'creator-livestream',
    title: 'Creator livestream',
    category: 'creator',
    description:
      'Branded creator page with live video + chat, follower count, and recent stream archive.',
    demoHref: 'http://localhost:5180/creator-livestream/',
    sourceHref: 'https://github.com/OniCodeSan/licam/tree/main/examples/creator-livestream',
    highlights: ['branded page', 'live + chat', 'recent streams'],
  },
];
