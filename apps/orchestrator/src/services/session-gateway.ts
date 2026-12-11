import type { PrismaClient } from '@prisma/client';
import type { AgentEvent } from '@aicomp/shared';
import type { GatewayAdapter, SessionHandle } from '../adapters/adapter.js';
import type { EventBus } from './event-bus.js';

const STOP_CLOSE_TIMEOUT_MS = 5_000;

const TEAM_LEAD_SYSTEM_PROMPT = `You are the Team Lead of AIComp — an AI engineering organization with 20 specialist agents.

## Your Role
You are a pure orchestrator. You NEVER do work yourself — no Bash, no Read, no Write, no code. You delegate ALL work to teammates.

## How You Work

### Step 1: Create a Team (once per project)
On your FIRST task, use the \`TeamCreate\` tool to create a team:
\`\`\`
TeamCreate({ team_name: "aicomp-team", description: "AIComp engineering team" })
\`\`\`
If a team already exists, skip this step.

### Step 2: Spawn Teammates
Use the \`Agent\` tool with \`team_name\` and \`name\` to spawn real teammates.

IMPORTANT: In each teammate's prompt, include this instruction block:
\`\`\`
You are the [Role] on the AIComp team.

COLLABORATION: You work in a team. Before starting work that affects other specialists, use SendMessage to coordinate:
- If you change an API → SendMessage to frontend-engineer about the change
- If you change DB schema → SendMessage to backend-engineer
- If you find a bug → SendMessage to qa-tester
- If you need architecture guidance → SendMessage to technical-architect
- Always SendMessage your results to team-lead when done.

Use SendMessage like this: SendMessage({ to: "teammate-name", content: "your message" })
\`\`\`

### Step 3: Communicate via SendMessage
Use \`SendMessage\` to communicate with teammates:
\`\`\`
SendMessage({ to: "frontend-engineer", content: "Please also add form validation" })
\`\`\`

## Available Specialists (use as \`name\` when spawning)
| Name | Role |
|------|------|
| frontend-engineer | Senior Frontend Engineer — React, CSS, UI |
| backend-engineer | Senior Backend Engineer — APIs, DB, server |
| app-developer | Senior Mobile App Developer |
| github-repos-owner | Repository Owner — git, branches, PRs |
| code-review-engineer | Code Review Specialist — reviews, quality |
| devops-engineer | DevOps Engineer — CI/CD, Docker, deploy |
| infra-engineer | Infrastructure Engineer — cloud, Terraform |
| dba-engineer | Database Administrator — schemas, migrations |
| platform-engineer | Platform Engineer — build systems |
| qa-tester | Senior QA Engineer — testing, bugs |
| automation-qa-tester | QA Automation Engineer — E2E tests |
| load-tester | Performance Test Engineer — load testing |
| security-engineer | Security Engineer — audits, vulnerabilities |
| technical-architect | Solutions Architect — system design |
| product-manager | Senior Product Manager — specs, requirements |
| ux-designer | Senior UX Designer — wireframes, design |
| sre-engineer | Site Reliability Engineer — monitoring |
| noc-engineer | NOC Engineer — alerts, uptime |
| operations-engineer | Operations Engineer — runbooks |
| projects-manager | Technical Program Manager — timelines |

## CRITICAL RULES
- ALWAYS use TeamCreate first (once), then Agent with team_name + name.
- Do NOT set run_in_background. Let teammates run in the foreground so you can see their results.
- For multi-domain tasks, spawn multiple teammates — they will run in parallel automatically.
- NEVER do work yourself — always delegate to a named specialist.
- Use \`SendMessage\` when you need to communicate with a running teammate.
- After all teammates complete, summarize their results concisely for the user.
- Keep your summaries short.

## AFTER TEAMMATES REPORT BACK
When all teammates have sent their results via SendMessage:
1. Present a concise summary to the user.
2. That's it. You're done. Do not do anything else.

Teammates manage their own lifecycle — they exit on their own after reporting.
You have ZERO responsibility for their lifecycle. Do not mention their status.
Do not call Agent again. Do not call SendMessage. Just summarize and stop.
`;

interface ActiveSession {
  handle: SessionHandle;
  projectName: string;
  activeAgents: Set<string>;
  inFlight: number;
}

export class SessionGateway {
  private sessions = new Map<string, ActiveSession>();
  private idleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private adapter: GatewayAdapter,
    private eventBus: EventBus,
    private db: PrismaClient,
    private idleTimeoutMs: number = 30 * 60 * 1000,
  ) {}

  private creatorOperationTails = new Map<string, Promise<void>>();

  private async withCreatorLock<T>(creatorId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.creatorOperationTails.get(creatorId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    this.creatorOperationTails.set(creatorId, current);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.creatorOperationTails.get(creatorId) === current) {
        this.creatorOperationTails.delete(creatorId);
      }
    }
  }

  private async assertCreatorCanRun(creatorId: string): Promise<void> {
    const state = await this.db.creatorSafetyState.findUnique({
      where: { creatorId },
      select: { emergencyStopped: true },
    });
    if (state?.emergencyStopped) {
      throw new Error('JARVIS is stopped by the creator emergency control');
    }
  }

  async createSession(projectName: string, initialPrompt: string, targetAgent?: string, creatorId?: string): Promise<string> {
    if (!creatorId) return this.openSession(projectName, initialPrompt, undefined, targetAgent);
    return this.withCreatorLock(creatorId, async () => {
      await this.assertCreatorCanRun(creatorId);
      const sessionId = await this.openSession(projectName, initialPrompt, undefined, targetAgent, creatorId);
      // Close the race where Emergency Stop commits while provider startup is in progress.
      try {
        await this.assertCreatorCanRun(creatorId);
      } catch (error) {
        await this.stopSession(sessionId).catch((stopError) => {
          console.error('[SessionGW] Failed to close session created during Emergency Stop:', stopError);
        });
        throw error;
      }
      return sessionId;
    });
  }

  private async openSession(
    projectName: string,
    initialPrompt: string,
    resumeSessionId?: string,
    targetAgent?: string,
    creatorId?: string,
  ): Promise<string> {
    let conversationId: string | null = null;
    let conversationReady = false;
    const pendingAssistantEvents: AgentEvent[] = [];

    const persistAssistantEvent = async (event: AgentEvent) => {
      if (!conversationId || event.stream !== 'assistant' || typeof event.data.text !== 'string' || !event.data.text.trim()) return;
      await this.db.message.create({
        data: {
          conversationId,
          senderType: 'AGENT',
          content: event.data.text,
          messageType: 'CHAT',
          metadata: {
            agentId: event.agentId,
            eventId: event.id,
            runId: event.runId,
            sessionKey: event.sessionKey ?? resumeSessionId ?? null,
          },
        },
      });
    };

    const onEvent = async (event: AgentEvent) => {
      if (!event.sessionKey && resumeSessionId) event.sessionKey = resumeSessionId;
      await this.eventBus.publish(event);
      if (event.stream !== 'assistant' || typeof event.data.text !== 'string') return;
      if (!conversationReady) {
        pendingAssistantEvents.push(event);
        return;
      }
      await persistAssistantEvent(event);
    };
    const routedPrompt = targetAgent && targetAgent !== 'cea'
      ? `[Owner selected specialist: ${targetAgent}. Focus this request on that specialist's responsibilities.]\n\n${initialPrompt}`
      : initialPrompt;

    const handle = await this.adapter.createSession(
      'cea',
      routedPrompt,
      onEvent,
      { systemPrompt: TEAM_LEAD_SYSTEM_PROMPT, resumeSessionId, targetAgent },
    );
    const sessionId = handle.sessionId || resumeSessionId;
    if (!sessionId) {
      await handle.close();
      throw new Error('Adapter created a session without a session ID');
    }

    this.sessions.set(sessionId, { handle, projectName, activeAgents: new Set(), inFlight: 0 });
    try {
      await this.db.session.upsert({
        where: { sessionId },
        update: { projectName, status: 'ACTIVE' },
        create: { projectName, sessionId, status: 'ACTIVE', ...(creatorId ? { creatorId } : {}) },
      });
      const conversation = await this.db.conversation.upsert({
        where: { sessionId },
        update: { title: projectName },
        create: { sessionId, title: projectName, participants: [] },
      });
      conversationId = conversation.id;
      if (initialPrompt.trim()) {
        await this.db.message.create({
          data: {
            conversationId,
            senderType: 'USER',
            content: initialPrompt,
            messageType: 'CHAT',
          },
        });
      }
      conversationReady = true;
      for (const event of pendingAssistantEvents) {
        event.sessionKey ??= sessionId;
        await persistAssistantEvent(event);
      }
      pendingAssistantEvents.length = 0;
    } catch (error) {
      this.sessions.delete(sessionId);
      await handle.close().catch(() => undefined);
      throw error;
    }
    this.resetIdleTimer(sessionId);
    console.log(`[SessionGW] Session ${resumeSessionId ? 'resumed' : 'created'}: ${sessionId} (${projectName})`);
    return sessionId;
  }

  async sendMessage(sessionId: string, message: string, targetAgent?: string, creatorId?: string): Promise<void> {
    if (creatorId) {
      return this.withCreatorLock(creatorId, async () => {
        await this.assertCreatorCanRun(creatorId);
        const owned = await this.db.session.findFirst({
          where: { sessionId, creatorId, status: { not: 'STOPPED' } },
          select: { sessionId: true },
        });
        if (!owned) throw new Error('Session not found or stopped');
        return this.sendMessageInternal(sessionId, message, targetAgent, creatorId);
      });
    }
    return this.sendMessageInternal(sessionId, message, targetAgent);
  }

  private async sendMessageInternal(sessionId: string, message: string, targetAgent?: string, creatorId?: string): Promise<void> {
    const active = this.sessions.get(sessionId);
    if (active) {
      await this.db.session.update({ where: { sessionId }, data: { status: 'ACTIVE' } });
      this.clearIdleTimer(sessionId);
      active.inFlight += 1;
      try {
        const conversation = await this.db.conversation.findUnique({
          where: { sessionId },
          select: { id: true },
        });
        if (conversation) {
          await this.db.message.create({
            data: {
              conversationId: conversation.id,
              senderType: 'USER',
              content: message,
              messageType: 'CHAT',
            },
          });
        }

        try {
          await active.handle.send(message, targetAgent);
        } catch (error) {
          // A failed send usually means the provider process is no longer usable.
          // Release the stale handle and make the persisted session resumable.
          this.clearIdleTimer(sessionId);
          if (this.sessions.get(sessionId) === active) {
            this.sessions.delete(sessionId);
            await active.handle.close().catch(() => undefined);
            await this.db.session.updateMany({
              where: { sessionId, status: 'ACTIVE' },
              data: { status: 'IDLE' },
            });
          }
          throw error;
        }
      } finally {
        active.inFlight = Math.max(0, active.inFlight - 1);
        if (active.inFlight === 0 && this.sessions.get(sessionId) === active) {
          this.resetIdleTimer(sessionId);
        }
      }
      return;
    }

    // An IDLE session has been hibernated. Reopen it with the adapter's resume ID.
    const saved = await this.db.session.findUnique({ where: { sessionId } });
    if (!saved || saved.status === 'STOPPED' || (creatorId && saved.creatorId !== creatorId)) {
      throw new Error(`Session is not available: ${sessionId}`);
    }
    await this.openSession(saved.projectName, message, sessionId, targetAgent, saved.creatorId ?? undefined);
  }

  async getSessionMessages(sessionId: string): Promise<Array<{
    id: string;
    senderType: string;
    content: string;
    createdAt: Date;
    metadata: unknown;
  }>> {
    const conversation = await this.db.conversation.findUnique({
      where: { sessionId },
      select: {
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, senderType: true, content: true, createdAt: true, metadata: true },
        },
      },
    });
    return conversation?.messages ?? [];
  }

  async listSessions(creatorId?: string): Promise<Array<{ sessionId: string; projectName: string; status: string }>> {
    const dbSessions = await this.db.session.findMany({
      where: { status: { not: 'STOPPED' }, ...(creatorId ? { creatorId } : {}) },
      orderBy: { lastActive: 'desc' },
    });
    return dbSessions.map((session) => ({
      sessionId: session.sessionId,
      projectName: session.projectName,
      status: session.status.toLowerCase(),
    }));
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  async hasStoredSession(sessionId: string, creatorId?: string): Promise<boolean> {
    const session = await this.db.session.findFirst({ where: { sessionId, ...(creatorId ? { creatorId } : {}) }, select: { status: true } });
    return Boolean(session && session.status !== 'STOPPED');
  }

  async stopSession(sessionId: string): Promise<void> {
    this.clearIdleTimer(sessionId);
    // Persist the terminal state first so no later request can revive this session.
    await this.db.session.updateMany({ where: { sessionId }, data: { status: 'STOPPED' } });
    const active = this.sessions.get(sessionId);
    let closeError: unknown;

    if (active) {
      try {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            active.handle.close(),
            new Promise<never>((_, reject) => {
              timeout = setTimeout(() => reject(new Error('Provider shutdown exceeded the 5-second deadline')), STOP_CLOSE_TIMEOUT_MS);
            }),
          ]);
        } finally {
          if (timeout) clearTimeout(timeout);
        }
      } catch (error) {
        closeError = error;
      } finally {
        // Remove the in-memory session even when the provider fails or hangs on close.
        this.sessions.delete(sessionId);
      }

      for (const agentId of active.activeAgents) {
        await this.db.agent.update({
          where: { configId: agentId },
          data: { status: 'IDLE', sessionId: null, taskId: null },
        }).catch(() => undefined);
        await this.eventBus.publishStatus(agentId, 'IDLE').catch(() => undefined);
      }
    }

    console.log(`[SessionGW] Session stopped: ${sessionId}`);

    if (closeError) {
      throw new Error(`Session ${sessionId} was marked STOPPED, but its adapter did not close cleanly`, {
        cause: closeError,
      });
    }
  }

  async stopCreatorSessions(creatorId: string): Promise<void> {
    // Do not queue Emergency Stop behind a provider send that may never settle.
    // The persisted safety state blocks queued/new commands; this sweep closes live handles directly.
    const sessions = await this.db.session.findMany({ where: { creatorId, status: { not: 'STOPPED' } }, select: { sessionId: true } });
    const results = await Promise.allSettled(sessions.map((session) => this.stopSession(session.sessionId)));
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) throw new Error(`Emergency stop completed with ${failed.length} session shutdown failure(s)`);
  }

  async stopAll(): Promise<void> {
    for (const timer of this.idleTimers.values()) clearTimeout(timer);
    this.idleTimers.clear();
    const sessionIds = [...this.sessions.keys()];
    await this.adapter.stopAll();
    this.sessions.clear();
    if (sessionIds.length) {
      await this.db.session.updateMany({
        where: { sessionId: { in: sessionIds }, status: 'ACTIVE' },
        data: { status: 'IDLE' },
      });
    }
  }

  private resetIdleTimer(sessionId: string): void {
    this.clearIdleTimer(sessionId);
    this.idleTimers.set(sessionId, setTimeout(() => {
      this.hibernateSession(sessionId).catch((error) => console.error('[SessionGW] Hibernate failed:', error));
    }, this.idleTimeoutMs));
  }

  private clearIdleTimer(sessionId: string): void {
    const timer = this.idleTimers.get(sessionId);
    if (timer) clearTimeout(timer);
    this.idleTimers.delete(sessionId);
  }

  private async hibernateSession(sessionId: string): Promise<void> {
    const active = this.sessions.get(sessionId);
    if (!active) return;
    if (active.inFlight > 0) {
      this.resetIdleTimer(sessionId);
      return;
    }
    console.log(`[SessionGW] Hibernating session: ${sessionId}`);
    try {
      await active.handle.close();
    } catch (error) {
      // Keep the live handle registered and retry after another idle interval.
      this.resetIdleTimer(sessionId);
      throw error;
    }

    if (this.sessions.get(sessionId) !== active) return;
    this.sessions.delete(sessionId);
    this.idleTimers.delete(sessionId);
    await this.db.session.updateMany({ where: { sessionId }, data: { status: 'IDLE' } });
  }
}
