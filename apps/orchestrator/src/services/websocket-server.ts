import { Server as SocketServer } from 'socket.io';
import type { Server as HttpServer } from 'http';
import type { AgentEvent } from '@aicomp/shared';
import { REDIS_CHANNELS, REDIS_STREAMS } from '@aicomp/shared';
import type { EventBus } from './event-bus.js';
import type { SessionGateway } from './session-gateway.js';
import type { PrismaClient } from '@prisma/client';
import type { CreatorAuthService } from '../security/creator-auth-service.js';
import { AGENT_ROLE_MAP } from '@aicomp/shared';

export class WebSocketServer {
  private io: SocketServer;
  private sessionGateway: SessionGateway | null = null;
  private db: PrismaClient | null = null;
  private authService: CreatorAuthService | null = null;

  constructor(
    httpServer: HttpServer,
    private eventBus: EventBus,
  ) {
    const isProduction = process.env.NODE_ENV === 'production';
    const configuredWebOrigin = process.env.AICOMP_WEB_ORIGIN ?? process.env.RENDER_EXTERNAL_URL;
    const allowedOrigins = [
      ...(isProduction ? [] : ['http://localhost:3000', 'http://localhost:3001', /^https:\/\/[^/]+\.app\.github\.dev$/]),
      ...(configuredWebOrigin ? [configuredWebOrigin] : []),
    ];
    const isAllowedOrigin = (origin?: string) => !origin
      || origin === configuredWebOrigin
      || (!isProduction && (origin === 'http://localhost:3000'
        || origin === 'http://localhost:3001'
        || /^https:\/\/[^/]+\.app\.github\.dev$/.test(origin)));

    this.io = new SocketServer(httpServer, {
      cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST'],
      },
      // Enforce the same origin policy for WebSocket upgrades as well as polling.
      allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)),
      maxHttpBufferSize: 1024 * 1024,
    });


    this.setupHandlers();
  }

  /** Attach session gateway for routing chat messages */
  setSessionGateway(sg: SessionGateway): void {
    this.sessionGateway = sg;
  }

  setAuthService(authService: CreatorAuthService): void {
    this.authService = authService;
    this.io.use(async (socket, next) => {
      try {
        const token = String(socket.handshake.auth?.token ?? '');
        if (!token) throw new Error('Missing access token');
        const identity = await authService.authenticate(token);
        socket.data.creatorId = identity.creatorId;
        next();
      } catch {
        next(new Error('Unauthorized'));
      }
    });
    this.io.on('connection', (socket) => {
      const token = String(socket.handshake.auth?.token ?? '');
      socket.use(async (_packet, next) => {
        try {
          await authService.authenticate(token);
          next();
        } catch {
          next(new Error('Authentication expired or revoked'));
        }
      });
    });
  }

  /** Attach DB for sending agent status snapshots on connect */
  setDb(db: PrismaClient): void {
    this.db = db;
  }

  private setupHandlers(): void {
    this.io.on('connection', async (socket) => {
      console.log(`[WS] Client connected: ${socket.id}`);
      const creatorId = String(socket.data.creatorId ?? '');
      if (!creatorId || !this.authService) { socket.disconnect(true); return; }

      // Event history is sent only after the client joins a specific session room.
      // Never replay the global stream to every connected client.

      // Global agent status is intentionally hidden until it is tenant-scoped.

      // Send active session list on connect
      if (this.sessionGateway) {
        try {
          try { await this.authService!.requirePermission(creatorId, 'session', 'read'); } catch { socket.emit('session:list', []); return; }
        const sessions = await this.sessionGateway.listSessions(creatorId);
          socket.emit('session:list', sessions);
        } catch {
          // Best effort
        }
      }

      // Handle user chat messages — route to SessionGateway
      socket.on('chat:message', async (data: {
        content: string;
        sessionId?: string;
        projectName?: string;
        targetAgent?: string;
      }) => {
        if (!data || typeof data.content !== 'string' || !data.content.trim() || data.content.length > 10000) {
          socket.emit('chat:error', { message: 'Message must contain 1–10000 characters' });
          return;
        }
        if (data.sessionId !== undefined && (typeof data.sessionId !== 'string' || !data.sessionId.trim())) {
          socket.emit('chat:error', { message: 'Invalid session ID' });
          return;
        }
        if (data.projectName !== undefined && (typeof data.projectName !== 'string' || data.projectName.length > 120)) {
          socket.emit('chat:error', { message: 'Project name must be 120 characters or fewer' });
          return;
        }
        if (data.targetAgent && !AGENT_ROLE_MAP.has(data.targetAgent)) {
          socket.emit('chat:error', { message: 'Unknown target agent' });
          return;
        }
        try {
          await this.authService!.assertNotEmergencyStopped(creatorId);
          await this.authService!.requirePermission(creatorId, 'assistant', 'chat');
          await this.authService!.requirePermission(creatorId, 'session', data.sessionId ? 'write' : 'create');
        } catch (error) {
          socket.emit('chat:error', { message: error instanceof Error ? error.message : 'Permission denied' });
          return;
        }
        console.log(`[WS] Chat message (session: ${data.sessionId ?? 'new'}, project: ${data.projectName ?? 'default'}): ${data.content.slice(0, 80)}`);

        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }

        try {
          if (data.sessionId) {
            if (!(await this.sessionGateway.hasStoredSession(data.sessionId, creatorId))) {
              socket.emit('chat:error', { message: 'Session not found or stopped' });
              return;
            }
            await socket.join(`session:${data.sessionId}`);
            socket.to(`session:${data.sessionId}`).emit('chat:user-message', data);
            await this.sessionGateway.sendMessage(data.sessionId, data.content, data.targetAgent, creatorId);
          } else {
            const projectName = data.projectName ?? 'default';
            const sessionId = await this.sessionGateway.createSession(projectName, data.content, data.targetAgent, creatorId);
            await socket.join(`session:${sessionId}`);
            socket.emit('session:created', { sessionId, projectName });
            socket.to(`session:${sessionId}`).emit('chat:user-message', { ...data, sessionId });
            const history = await this.eventBus.getHistory(REDIS_STREAMS.EVENTS, '0', 500);
            socket.emit('event:history', history.filter((event) => event.sessionKey === sessionId));
          socket.emit('session:history', { sessionId, messages: await this.sessionGateway.getSessionMessages(sessionId) });
          }
        } catch (err) {
          console.error('[WS] Error routing message:', err);
          socket.emit('chat:error', { message: 'Failed to process message' });
        }
      });

      // Session management events
      socket.on('session:create', async (data: { projectName: string; message?: string }) => {
        if (!data || typeof data.projectName !== 'string' || !data.projectName.trim() || data.projectName.length > 120 || (data.message !== undefined && (typeof data.message !== 'string' || data.message.length > 10000))) {
          socket.emit('chat:error', { message: 'Project name must contain 1–120 characters' });
          return;
        }
        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }
        try {
          await this.authService!.assertNotEmergencyStopped(creatorId);
          await this.authService!.requirePermission(creatorId, 'assistant', 'chat');
          await this.authService!.requirePermission(creatorId, 'session', 'create');
          const sessionId = await this.sessionGateway.createSession(data.projectName, data.message ?? 'Hello', undefined, creatorId);
          await socket.join(`session:${sessionId}`);
          socket.emit('session:created', { sessionId, projectName: data.projectName });
          const history = await this.eventBus.getHistory(REDIS_STREAMS.EVENTS, '0', 500);
          socket.emit('event:history', history.filter((event) => event.sessionKey === sessionId));
          socket.emit('session:history', { sessionId, messages: await this.sessionGateway.getSessionMessages(sessionId) });
        } catch (err) {
          console.error('[WS] Error creating session:', err);
          socket.emit('chat:error', { message: 'Failed to create session' });
        }
      });

      socket.on('session:switch', async (data: { sessionId: string }) => {
        if (!data || typeof data.sessionId !== 'string' || !data.sessionId.trim()) {
          socket.emit('chat:error', { message: 'A valid session ID is required' });
          return;
        }
        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }
        try {
          await this.authService!.requirePermission(creatorId, 'session', 'read');
          if (await this.sessionGateway.hasStoredSession(data.sessionId, creatorId)) {
            for (const room of socket.rooms) {
              if (room.startsWith('session:')) await socket.leave(room);
            }
            await socket.join(`session:${data.sessionId}`);
            socket.emit('session:switched', { sessionId: data.sessionId });
            const history = await this.eventBus.getHistory(REDIS_STREAMS.EVENTS, '0', 500);
            socket.emit('event:history', history.filter((event) => event.sessionKey === data.sessionId));
            socket.emit('session:history', { sessionId: data.sessionId, messages: await this.sessionGateway.getSessionMessages(data.sessionId) });
          } else {
            socket.emit('chat:error', { message: `Session ${data.sessionId} not found` });
          }
        } catch (err) {
          console.error('[WS] Error switching session:', err);
          socket.emit('chat:error', { message: 'Failed to switch session' });
        }
      });

      socket.on('session:stop', async (data: { sessionId: string }) => {
        if (!data || typeof data.sessionId !== 'string' || !data.sessionId.trim()) {
          socket.emit('chat:error', { message: 'A valid session ID is required' });
          return;
        }
        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }
        try {
          await this.authService!.requirePermission(creatorId, 'session', 'stop');
          if (!(await this.sessionGateway.hasStoredSession(data.sessionId, creatorId))) throw new Error('Session not found');
          await this.sessionGateway.stopSession(data.sessionId);
          socket.emit('session:stopped', { sessionId: data.sessionId });
        } catch (err) {
          console.error('[WS] Error stopping session:', err);
          socket.emit('chat:error', { message: `Failed to stop session ${data.sessionId}` });
        }
      });

      socket.on('session:list', async () => {
        if (!this.sessionGateway) {
          socket.emit('session:list', []);
          return;
        }
        try {
          // Re-check permission for every packet so a revoked grant takes effect
          // without requiring the creator to reconnect their WebSocket.
          await this.authService!.requirePermission(creatorId, 'session', 'read');
          const sessions = await this.sessionGateway.listSessions(creatorId);
          socket.emit('session:list', sessions);
        } catch {
          socket.emit('session:list', []);
        }
      });

      // Remote terminal launch is intentionally unsupported in Codespaces/web clients.
      // Users should open the integrated Codespaces terminal directly.
      socket.on('session:open-terminal', () => {
        socket.emit('chat:error', {
          message: 'Terminal launch is not available from the browser. Open the Codespaces Terminal tab instead.',
        });
      });

      socket.on('disconnect', () => {
        console.log(`[WS] Client disconnected: ${socket.id}`);
      });
    });

    // Subscribe to Redis events and relay to all connected clients
    this.eventBus.subscribe(REDIS_CHANNELS.EVENTS, (event: AgentEvent) => {
      if (event.sessionKey) {
        this.io.to(`session:${event.sessionKey}`).emit('agent:event', event);
      }
      // Session-less events are deliberately not broadcast across creator accounts.
    }).catch((error) => {
      console.error('[WS] Failed to subscribe to Redis events:', error);
    });
  }

  /** Broadcast an event to all connected clients */
  broadcast(eventName: string, data: unknown): void {
    this.io.emit(eventName, data);
  }

  /** Get count of connected clients */
  get clientCount(): number {
    return this.io.engine.clientsCount;
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.io.close(() => resolve());
    });
  }
}
