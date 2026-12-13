import { describe, expect, it, vi } from 'vitest';
import type { EventBus } from './event-bus.js';
import { HookReceiver } from './hook-receiver.js';

describe('HookReceiver session isolation', () => {
  it('cleans up one Claude session without ending another session collaboration', async () => {
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const receiver = new HookReceiver(eventBus as unknown as EventBus, 'test-hook-secret');
    const processHook = (receiver as unknown as {
      processHook(payload: Record<string, unknown>): Promise<void>;
    }).processHook.bind(receiver);

    await processHook({
      hook_event_name: 'SubagentStart',
      session_id: 'session-a',
      agent_id: 'agent-a',
      agent_type: 'backend-engineer',
    });
    await processHook({
      hook_event_name: 'SubagentStart',
      session_id: 'session-b',
      agent_id: 'agent-b',
      agent_type: 'backend-engineer',
    });

    await processHook({ hook_event_name: 'SessionEnd', session_id: 'session-a' });

    const collaborationEvents = eventBus.publish.mock.calls
      .map(([event]) => event)
      .filter((event) => event.stream === 'collaboration');

    expect(collaborationEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ sessionKey: 'session-a', data: expect.objectContaining({ phase: 'end' }) }),
      expect.objectContaining({ sessionKey: 'session-b', data: expect.objectContaining({ phase: 'start' }) }),
    ]));
    expect(collaborationEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ sessionKey: 'session-b', data: expect.objectContaining({ phase: 'end' }) }),
    ]));

    await processHook({
      hook_event_name: 'SubagentStop',
      session_id: 'session-b',
      agent_id: 'agent-b',
    });
  });
});
