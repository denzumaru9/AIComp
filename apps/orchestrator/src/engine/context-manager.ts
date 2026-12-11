export interface ContextTurn {
  input: string;
  category: string;
  selectedAgents: string[];
  outcome: string;
  timestamp: number;
}

export interface SessionContext {
  sessionId: string;
  turns: ContextTurn[];
  lastCategory?: string;
  updatedAt: number;
}

/** Bounded in-memory context for SmartMock sessions; deliberately not durable memory. */
export class ContextManager {
  private readonly sessions = new Map<string, SessionContext>();
  constructor(private readonly maxTurns = 12, private readonly maxSessions = 500) {}

  get(sessionId: string): SessionContext {
    const existing = this.sessions.get(sessionId);
    if (existing) return { ...existing, turns: [...existing.turns] };
    return { sessionId, turns: [], updatedAt: Date.now() };
  }

  addTurn(sessionId: string, turn: ContextTurn): SessionContext {
    const current = this.sessions.get(sessionId) ?? { sessionId, turns: [], updatedAt: Date.now() };
    const next: SessionContext = {
      sessionId,
      turns: [...current.turns, turn].slice(-this.maxTurns),
      lastCategory: turn.category,
      updatedAt: Date.now(),
    };
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, next);
    while (this.sessions.size > this.maxSessions) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
    return { ...next, turns: [...next.turns] };
  }

  clear(sessionId: string): void { this.sessions.delete(sessionId); }
  clearAll(): void { this.sessions.clear(); }
  get size(): number { return this.sessions.size; }
}
