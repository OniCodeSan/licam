import { describe, expect, it, vi } from 'vitest';
import { TypedEmitter } from './emitter.js';

describe('TypedEmitter', () => {
  it('delivers payloads to subscribed listeners', () => {
    const e = new TypedEmitter();
    const fn = vi.fn();
    e.on('participant:joined', fn);
    e.emit('participant:joined', { identity: 'a', role: 'viewer' });
    expect(fn).toHaveBeenCalledWith({ identity: 'a', role: 'viewer' });
  });

  it('returns an unsubscribe function from on()', () => {
    const e = new TypedEmitter();
    const fn = vi.fn();
    const off = e.on('connected', fn);
    off();
    e.emit('connected', { sessionId: 's' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('once() fires exactly once', () => {
    const e = new TypedEmitter();
    const fn = vi.fn();
    e.once('connected', fn);
    e.emit('connected', { sessionId: 's1' });
    e.emit('connected', { sessionId: 's2' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('isolates errors thrown by one listener from others', () => {
    const e = new TypedEmitter();
    const calls: string[] = [];
    e.on('connected', () => calls.push('a'));
    e.on('connected', () => {
      throw new Error('boom');
    });
    e.on('connected', () => calls.push('c'));
    e.emit('connected', { sessionId: 's' });
    expect(calls).toEqual(['a', 'c']);
  });

  it('snapshot semantics: unsubscribing during emit is safe', () => {
    const e = new TypedEmitter();
    const calls: string[] = [];
    const offB = e.on('connected', () => {
      calls.push('b');
      offB();
    });
    e.on('connected', () => calls.push('c'));
    e.emit('connected', { sessionId: 's' });
    expect(calls).toEqual(['b', 'c']);
  });
});
