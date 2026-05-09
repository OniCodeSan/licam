import { describe, expect, it, vi } from 'vitest';
import { NoopEventBus, RedisStreamsEventBus } from './event-bus.js';
import { buildEvent } from './events.js';

const projectId = '00000000-0000-0000-0000-000000000001';

describe('RedisStreamsEventBus', () => {
  it('publishes an event with metadata fields and returns the stream id', async () => {
    const xadd = vi.fn().mockResolvedValue('1700000000000-0');
    const bus = new RedisStreamsEventBus({ xadd });
    const ev = buildEvent({
      type: 'reaction.sent',
      version: 1,
      projectId,
      roomId: '00000000-0000-0000-0000-000000000002',
      payload: { identity: 'u', kind: 'fire' },
    });
    const id = await bus.publish(ev);
    expect(id).toBe('1700000000000-0');
    expect(xadd).toHaveBeenCalledTimes(1);
    const args = xadd.mock.calls[0]!;
    expect(args[0]).toBe('aurora:bus:domain');
    expect(args).toContain('reaction.sent');
    expect(args).toContain(projectId);
  });

  it('throws when xadd returns null', async () => {
    const xadd = vi.fn().mockResolvedValue(null);
    const bus = new RedisStreamsEventBus({ xadd });
    const ev = buildEvent({
      type: 'reaction.sent',
      version: 1,
      projectId,
      payload: { identity: 'u', kind: 'fire' },
    });
    await expect(bus.publish(ev)).rejects.toThrow(/event_bus_publish_failed/);
  });
});

describe('NoopEventBus', () => {
  it('returns the eventId as the publish ack', async () => {
    const bus = new NoopEventBus();
    const ev = buildEvent({
      type: 'reaction.sent',
      version: 1,
      projectId,
      payload: { identity: 'u', kind: 'fire' },
    });
    expect(await bus.publish(ev)).toBe(ev.eventId);
  });
});
