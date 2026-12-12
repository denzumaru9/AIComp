'use client';

import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAgentStore } from '@/store/agent-store';
import type { AgentEvent, AgentStatus } from '@aicomp/shared';
import { AGENT_ROLE_MAP } from '@aicomp/shared';
import type { ActiveCollaboration } from '@/store/agent-store';
import { extractShortResponse } from '@/lib/voice-utils';
import { getAccessToken, registerTokenRefreshHandler } from '@/lib/auth-client';


export function useSocket() {
  const socketRef = useRef<Socket | null>(null);
  const {
    handleEvent,
    handleCollaborationEvent,
    handleMovementEvent,
    handleCollaborationSnapshot,
    setConnected,
    addMessage,
    initAgents,
    updateAgentStatus,
    createSessionState,
    setSessionMessages,
    handleSessionEvent,
    addBabyAgent,
    removeBabyAgent,
  } = useAgentStore();

  useEffect(() => {
    // Initialize agent positions on mount
    initAgents();

    const orchestratorUrl = process.env.NEXT_PUBLIC_ORCHESTRATOR_URL ?? window.location.origin;
    const socket = io(orchestratorUrl, {
      transports: ['websocket'],
      auth: (callback) => callback({ token: getAccessToken() }),
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: Infinity,
    });

    socketRef.current = socket;
    registerTokenRefreshHandler(() => { socket.disconnect(); socket.connect(); });

    socket.on('connect', () => {
      console.log('[WS] Connected to orchestrator');
      setConnected(true);
      const activeSessionId = useAgentStore.getState().activeSessionId;
      if (activeSessionId) {
        socket.emit('session:switch', { sessionId: activeSessionId });
      }
      addMessage({
        id: `sys-${Date.now()}`,
        sender: 'system',
        content: 'Connected to AIComp Orchestrator',
        timestamp: Date.now(),
      });
    });

    socket.on('connect_error', (error) => {
      console.error('[WS] Connection failed:', error.message);
      setConnected(false);
    });

    socket.on('disconnect', () => {
      console.log('[WS] Disconnected from orchestrator');
      setConnected(false);
      addMessage({
        id: `sys-${Date.now()}`,
        sender: 'system',
        content: 'Disconnected from orchestrator \u2014 reconnecting...',
        timestamp: Date.now(),
      });
    });

    // Receive event history on connect
    socket.on('event:history', (events: AgentEvent[]) => {
      for (const event of events) {
        if (event.stream === 'collaboration') {
          handleCollaborationEvent(event);
        } else if (event.stream === 'movement') {
          handleMovementEvent(event);
        } else {
          handleEvent(event);
        }
      }
    });

    // Receive current agent statuses from DB (ensures UI is correct even if events have rotated out)
    socket.on('agent:status-snapshot', (agents: Array<{ configId: string; status: string }>) => {
      for (const { configId, status } of agents) {
        updateAgentStatus(configId, status as AgentStatus);
      }
    });

    // Receive active collaboration snapshot on connect (for page refresh mid-collaboration)
    socket.on('collaboration:snapshot', (collabs: ActiveCollaboration[]) => {
      handleCollaborationSnapshot(collabs);
    });

    // Real-time agent events
    socket.on('agent:event', (event: AgentEvent) => {
      // Route collaboration events to the dedicated handler
      if (event.stream === 'collaboration' as string) {
        handleCollaborationEvent(event);
        return;
      }

      // Route movement events to the dedicated handler
      if (event.stream === 'movement' as string) {
        handleMovementEvent(event);
        return;
      }

      // Default: standard event handling
      handleEvent(event);

      // Add assistant text to chat
      if (event.stream === 'assistant' && event.data.text) {
        const roleMeta = AGENT_ROLE_MAP.get(event.agentId);
        addMessage({
          id: event.id,
          sender: 'agent',
          agentId: event.agentId,
          agentName: roleMeta?.name ?? event.agentId,
          content: event.data.text as string,
          timestamp: event.timestamp,
        });
      }
    });

    socket.on('chat:error', (data: { message?: string }) => {
      addMessage({
        id: `error-${Date.now()}`,
        sender: 'system',
        content: data?.message ?? 'The Orchestrator could not complete that request.',
        timestamp: Date.now(),
      });
    });

    // ── Session events ──────────────────────────────────────
    socket.on('session:list', (sessions: Array<{ sessionId: string; projectName: string; status: string }>) => {
      for (const s of sessions) {
        createSessionState(s.sessionId, s.projectName);
        if (s.status === 'stopped') {
          handleSessionEvent({ type: 'stopped', sessionId: s.sessionId });
        }
      }
    });

    socket.on('session:history', (data: {
      sessionId: string;
      messages: Array<{
        id: string;
        senderType: 'USER' | 'AGENT' | 'SYSTEM';
        content: string;
        createdAt: string | Date;
        metadata?: Record<string, unknown> | null;
      }>;
    }) => {
      const messages = data.messages.map((message) => {
        const agentId = typeof message.metadata?.agentId === 'string' ? message.metadata.agentId : undefined;
        const roleMeta = agentId ? AGENT_ROLE_MAP.get(agentId) : undefined;
        return {
          id: message.id,
          sender: message.senderType === 'USER' ? 'user' as const : message.senderType === 'SYSTEM' ? 'system' as const : 'agent' as const,
          agentId,
          agentName: roleMeta?.name ?? agentId,
          content: message.content,
          timestamp: new Date(message.createdAt).getTime(),
        };
      });
      setSessionMessages(data.sessionId, messages);
    });

    socket.on('session:created', (data: { sessionId: string; projectName: string }) => {
      handleSessionEvent({ type: 'created', sessionId: data.sessionId, projectName: data.projectName });
    });

    socket.on('session:switched', (data: { sessionId: string }) => {
      handleSessionEvent({ type: 'switched', sessionId: data.sessionId });
    });

    socket.on('session:stopped', (data: { sessionId: string }) => {
      handleSessionEvent({ type: 'stopped', sessionId: data.sessionId });
    });

    // ── Baby agent events ─────────────────────────────────
    socket.on('baby-agent:spawn', (data: { taskId: string; parentAgentId: string; type: string }) => {
      addBabyAgent(data.taskId, data.parentAgentId, data.type);
    });

    socket.on('baby-agent:remove', (data: { taskId: string }) => {
      removeBabyAgent(data.taskId);
    });

    // ── Chat stream (team lead output) ────────────────────
    socket.on('chat:stream', (data: { text: string; agentId?: string; agentName?: string }) => {
      addMessage({
        id: `stream-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'agent',
        agentId: data.agentId,
        agentName: data.agentName,
        content: data.text,
        timestamp: Date.now(),
      });
    });

    return () => {
      registerTokenRefreshHandler(null);
      socket.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  
const sendMessage = (content: string, targetAgent?: string) => {
  if (socketRef.current?.connected) {
    const sessionId = useAgentStore.getState().activeSessionId;

    socketRef.current.emit('chat:message', {
      content,
      targetAgent,
      ...(sessionId ? { sessionId } : {}),
    });

    addMessage({
      id: `user-${Date.now()}`,
      sender: 'user',
      content,
      timestamp: Date.now(),
    });
  } else {
    addMessage({
      id: `sys-${Date.now()}`,
      sender: 'system',
      content: 'Not connected to the Orchestrator. Your message was not sent.',
      timestamp: Date.now(),
    });
  }
};

  /** Local sentence extraction for TTS; no unavailable server event or API call. */
  const summarize = async (text: string): Promise<string> => extractShortResponse(text);

  /** Switch the active session through the Orchestrator. */
  const switchSession = (sessionId: string) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('session:switch', { sessionId });
    } else {
      addMessage({ id: `sys-${Date.now()}`, sender: 'system', content: 'Cannot switch sessions while disconnected.', timestamp: Date.now() });
    }
  };

  const createSession = (projectName: string) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('session:create', { projectName, message: '' });
    } else {
      addMessage({ id: `sys-${Date.now()}`, sender: 'system', content: 'Cannot create a session while disconnected.', timestamp: Date.now() });
    }
  };



  return { sendMessage, summarize, switchSession, createSession };
}
