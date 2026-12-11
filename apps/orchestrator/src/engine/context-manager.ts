import type { IntentCategory } from './intent-parser.js';

export interface ContextTurn {
  input: string;
  category: IntentCategory;
  selectedAgents: string[];
  outcome: string;
  timestamp: number;
}

export interface SessionContext {
  sessionId: string;
  turns: ContextTurn[];
  lastCategory?: IntentCategory;
  updatedAt: number;
}

/** Bounded in-memory context for SmartMock sessions; deliberately not durable memory. */
export class ContextManager {
  private readonly sessions = new Map<string, SessionContext>();
  constructor(private readonly maxTurns = 12, private readonly maxSessions = 500) {}

  private copy(context: SessionContext): SessionContext {
    return { ...context, turns: context.turns.map((turn) => ({
      ...turn, selectedAgents: [...turn.selectedAgents],
    })) };
  }

  get(sessionId: string): SessionContext {
    const existing = this.sessions.get(sessionId);
    return existing ? this.copy(existing) : { sessionId, turns: [], updatedAt: Date.now() };
  }

  addTurn(sessionId: string, turn: ContextTurn): SessionContext {
    const current = this.sessions.get(sessionId) ?? { sessionId, turns: [], updatedAt: Date.now() };
    const next: SessionContext = {
      sessionId,
      turns: [...current.turns, { ...turn, selectedAgents: [...turn.selectedAgents] }].slice(-this.maxTurns),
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
    return this.copy(next);
  }

  clear(sessionId: string): void { this.sessions.delete(sessionId); }
  clearAll(): void { this.sessions.clear(); }
  get size(): number { return this.sessions.size; }
}
