export const REDIS_CHANNELS = {
  /** Global event stream (all agents) */
  EVENTS: 'aicomp:events',
  /** Per-agent event stream: aicomp:agent:{configId}:events */
  agentEvents: (configId: string) => `aicomp:agent:${configId}:events`,
  /** Per-agent status: aicomp:agent:{configId}:status */
  agentStatus: (configId: string) => `aicomp:agent:${configId}:status`,
  /** Task status changes */
  TASK_UPDATES: 'aicomp:tasks:updates',
  /** User-agent chat messages */
  CHAT_MESSAGES: 'aicomp:chat:messages',
  /** Collaboration lifecycle events */
  COLLABORATIONS: 'aicomp:collaborations',
  /** Per-collaboration message stream */
  collaborationMessages: (collabId: string) =>
    `aicomp:collaboration:${collabId}:messages`,
} as const;

/** Redis Stream keys (persistent) */
export const REDIS_STREAMS = {
  /** Main event stream for history/replay */
  EVENTS: 'aicomp:events:stream',
  /** Per-agent event stream */
  agentEvents: (configId: string) => `aicomp:agent:${configId}:stream`,
  /** Collaboration event history */
  COLLABORATIONS: 'aicomp:collaborations:stream',
} as const;
