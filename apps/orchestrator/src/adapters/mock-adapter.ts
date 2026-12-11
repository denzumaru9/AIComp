import { randomUUID } from 'node:crypto';
import type { GatewayAdapter, SessionHandle, AgentEventCallback, SessionOptions, SessionInfo } from './adapter.js';
import { SmartMockEngine } from '../engine/smart-mock-engine.js';

export class MockAdapter implements GatewayAdapter {
  private sessions = new Map<string, SessionInfo>();
  private handles = new Map<string, SessionHandle>();
  private engine = new SmartMockEngine();

  async createSession(
    configId: string,
    initialPrompt: string,
    onEvent: AgentEventCallback,
    options?: SessionOptions,
  ): Promise<SessionHandle> {
    const sessionId = options?.resumeSessionId ?? `mock-${randomUUID()}`;
    const now = Date.now();
    this.sessions.set(sessionId, {
      sessionId,
      summary: 'Mock session (local simulation)',
      lastModified: now,
      createdAt: now,
    });

    let closed = false;
    let queue: Promise<void> = Promise.resolve();

    const handle: SessionHandle = {
      sessionId,
      configId,
      send: async (message: string, targetAgent?: string) => {
        if (closed) throw new Error('Mock session is closed');
        const run = async () => {
          if (closed) throw new Error('Mock session is closed');
          const current = this.sessions.get(sessionId);
          this.sessions.set(sessionId, {
            sessionId,
            summary: current?.summary ?? 'Mock session (local simulation)',
            createdAt: current?.createdAt ?? now,
            lastModified: Date.now(),
          });
          await this.engine.execute(message, sessionId, onEvent, targetAgent);
        };
        queue = queue.then(run, run);
        await queue;
      },
      close: async () => {
        closed = true;
        this.handles.delete(sessionId);
        this.engine.clearSessionContext(sessionId);
        this.sessions.delete(sessionId);
      },
    };

    this.handles.set(sessionId, handle);
    try {
      if (initialPrompt.trim()) await handle.send(initialPrompt, options?.targetAgent);
      return handle;
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  async listSessions(): Promise<SessionInfo[]> {
    return [...this.sessions.values()];
  }

  async stop(handle: SessionHandle): Promise<void> {
    await handle.close();
  }

  async stopAll(): Promise<void> {
    for (const handle of [...this.handles.values()]) await handle.close();
  }
}
