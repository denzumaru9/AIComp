import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type Redis from 'ioredis';
import type { AgentEvent } from '@aicomp/shared';
import { REDIS_CHANNELS, REDIS_STREAMS } from '@aicomp/shared';
import { EventBus } from './event-bus.js';

function createRedisMocks() {
  const subscriber = new EventEmitter() as EventEmitter & { subscribe: ReturnType<typeof vi.fn> };
  subscriber.subscribe = vi.fn().mockResolvedValue(1);
  const publisher = {
    xadd: vi.fn().mockResolvedValue('1-0'),
    publish: vi.fn().mockResolvedValue(1),
    xrevrange: vi.fn().mockResolvedValue([]),
    xrange: vi.fn().mockResolvedValue([]),
  };
  return {
    publisher: publisher as unknown as Redis & typeof publisher,
    subscriber: subscriber as unknown as Redis & typeof subscriber,
  };
}

const sampleEvent: AgentEvent = {
  id: 'event-1',
  agentId: 'backend-engineer',
  runId: 'run-1',
  seq: 1,
  stream: 'assistant',
  timestamp: 123,
  sessionKey: 'session-1',
  data: { text: 'A persisted response' },
};

describe('EventBus', () => {
  it('writes events to global and per-agent streams before publishing', async () => {
    const { publisher, subscriber } = createRedisMocks();
    const bus = new EventBus(publisher, subscriber);

    await bus.publish(sampleEvent);

    expect(publisher.xadd).toHaveBeenCalledTimes(2);
    expect(publisher.xadd).toHaveBeenNthCalledWith(
      1,
      REDIS_STREAMS.EVENTS,
      'MAXLEN', '~', 10000,
      '*',
      'data', JSON.stringify(sampleEvent),
    );
    expect(publisher.xadd).toHaveBeenNthCalledWith(
      2,
      REDIS_STREAMS.agentEvents(sampleEvent.agentId),
      'MAXLEN', '~', 2000,
      '*',
      'data', JSON.stringify(sampleEvent),
    );
    expect(publisher.publish).toHaveBeenCalledWith(REDIS_CHANNELS.EVENTS, JSON.stringify(sampleEvent));
    expect(publisher.publish).toHaveBeenCalledWith(
      REDIS_CHANNELS.agentEvents(sampleEvent.agentId),
      JSON.stringify(sampleEvent),
    );
  });

  it('replays stream entries in chronological order and skips malformed records', async () => {
    const { publisher, subscriber } = createRedisMocks();
    publisher.xrevrange.mockResolvedValue([
      ['3-0', ['data', JSON.stringify({ ...sampleEvent, id: 'event-3' })]],
      ['2-0', ['data', JSON.stringify({ ...sampleEvent, id: 'event-2' })]],
      ['1-0', ['data', '{invalid']],
    ]);
    const bus = new EventBus(publisher, subscriber);

    const history = await bus.getHistory(REDIS_STREAMS.EVENTS, '0', 900);

    expect(publisher.xrevrange).toHaveBeenCalledWith(REDIS_STREAMS.EVENTS, '+', '-', 'COUNT', 500);
    expect(history.map((event) => event.id)).toEqual(['event-2', 'event-3']);
  });

  it('subscribes only the requested channel and ignores invalid JSON', async () => {
    const { publisher, subscriber } = createRedisMocks();
    const bus = new EventBus(publisher, subscriber);
    const callback = vi.fn();

    await bus.subscribe('aicomp:test', callback);
    subscriber.emit('message', 'other:channel', JSON.stringify(sampleEvent));
    subscriber.emit('message', 'aicomp:test', '{invalid');
    subscriber.emit('message', 'aicomp:test', JSON.stringify(sampleEvent));

    expect(subscriber.subscribe).toHaveBeenCalledWith('aicomp:test');
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(sampleEvent);
  });
});
