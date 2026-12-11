import { describe, expect, it } from 'vitest';
import { MockAdapter } from './mock-adapter.js';

describe('MockAdapter', () => {
  it('creates a local session, emits events, and accepts follow-up messages', async () => {
    const adapter = new MockAdapter();
    const events: string[] = [];
    const handle = await adapter.createSession('cea', 'Buat rencana aplikasi', async (event) => {
      events.push(event.stream);
    });

    expect(handle.sessionId.startsWith('mock-')).toBe(true);
    await handle.send('Lakukan pengujian otomatis', 'automation-qa-tester');
    expect(events).toContain('collaboration');
    expect(events).toContain('assistant');
    expect((await adapter.listSessions()).some((session) => session.sessionId === handle.sessionId)).toBe(true);

    await handle.close();
    expect(await adapter.listSessions()).toHaveLength(0);
  });
});
