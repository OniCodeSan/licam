import { describe, expect, it } from 'vitest';
import { buildEvent, parseEvent, safeParseEvent } from './events.js';

const projectId = '11111111-1111-1111-1111-111111111111';
const roomId = '22222222-2222-2222-2222-222222222222';
const sessionId = '33333333-3333-3333-3333-333333333333';

describe('event envelope', () => {
  it('builds a typed event with sane defaults', () => {
    const ev = buildEvent({
      type: 'viewer.joined',
      version: 1,
      projectId,
      roomId,
      payload: { sessionId, identity: 'user-1', connectionId: 'c-1' },
    });
    expect(ev.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(ev.version).toBe(1);
    expect(ev.type).toBe('viewer.joined');
    expect(ev.payload.identity).toBe('user-1');
    expect(ev.occurredAt).toMatch(/T/);
  });

  it('rejects an invalid payload at build time', () => {
    expect(() =>
      buildEvent({
        type: 'message.sent',
        version: 1,
        projectId,
        // @ts-expect-error — testing runtime validation
        payload: { messageId: 'not-a-uuid', identity: 'u', body: '' },
      }),
    ).toThrow();
  });

  it('round-trips through parseEvent', () => {
    const ev = buildEvent({
      type: 'reaction.sent',
      version: 1,
      projectId,
      roomId,
      payload: { identity: 'u', kind: 'fire' },
    });
    const wire = JSON.parse(JSON.stringify(ev));
    const parsed = parseEvent(wire);
    expect(parsed.eventId).toBe(ev.eventId);
    expect(parsed.payload).toEqual(ev.payload);
  });

  it('rejects unknown event types', () => {
    const wire = {
      eventId: '00000000-0000-0000-0000-000000000001',
      version: 1,
      type: 'made.up',
      occurredAt: new Date().toISOString(),
      projectId,
      payload: {},
    };
    expect(() => parseEvent(wire)).toThrow(/Unknown event type/);
  });

  it('safeParseEvent reports failure without throwing', () => {
    const result = safeParseEvent({ nope: true });
    expect(result.ok).toBe(false);
  });
});
