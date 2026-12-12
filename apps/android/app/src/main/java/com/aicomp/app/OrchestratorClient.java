package com.aicomp.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.net.URISyntaxException;
import java.util.Collections;

import io.socket.client.IO;
import io.socket.client.Socket;

public final class OrchestratorClient {
    public interface Listener {
        void onConnected();
        void onDisconnected();
        void onConnectionError();
        void onChatError(String message);
        void onUserMessage(String content);
        void onAgentMessage(String name, String content);
        void onAgentEvent(JSONObject event);
        void onEventHistory(JSONArray events);
        void onAgentStatuses(JSONArray agents);
        void onSessionList(JSONArray sessions);
        void onSessionCreated(String sessionId);
    }

    private final Listener listener;
    private Socket socket;

    public OrchestratorClient(Listener listener) {
        this.listener = listener;
    }

    public void connect(String url, String accessToken) throws URISyntaxException {
        disconnect();
        IO.Options options = new IO.Options();
        options.transports = new String[]{"websocket"};
        options.reconnection = true;
        options.reconnectionDelay = 1000;
        options.auth = Collections.singletonMap("token", accessToken);
        socket = IO.socket(url, options);
        socket.on(Socket.EVENT_CONNECT, args -> {
            listener.onConnected();
            socket.emit("session:list");
        });
        socket.on(Socket.EVENT_DISCONNECT, args -> listener.onDisconnected());
        socket.on(Socket.EVENT_CONNECT_ERROR, args -> listener.onConnectionError());
        socket.on("chat:error", args -> {
            JSONObject data = firstObject(args);
            listener.onChatError(data.optString("message", "Pesan gagal diproses."));
        });
        socket.on("chat:user-message", args -> {
            JSONObject data = firstObject(args);
            listener.onUserMessage(data.optString("content", ""));
        });
        socket.on("chat:stream", args -> {
            JSONObject data = firstObject(args);
            listener.onAgentMessage(
                    data.optString("agentName", "AIComp"),
                    data.optString("text", ""));
        });
        socket.on("agent:event", args -> listener.onAgentEvent(firstObject(args)));
        socket.on("event:history", args ->
                listener.onEventHistory(firstArray(args)));
        socket.on("agent:status-snapshot", args ->
                listener.onAgentStatuses(firstArray(args)));
        socket.on("session:list", args ->
                listener.onSessionList(firstArray(args)));
        socket.on("session:created", args -> {
            JSONObject data = firstObject(args);
            listener.onSessionCreated(data.optString("sessionId", null));
        });
        socket.connect();
    }

    public boolean isConnected() {
        return socket != null && socket.connected();
    }

    public void sendMessage(String content, String targetAgent, String sessionId)
            throws JSONException {
        if (!isConnected()) {
            return;
        }
        JSONObject payload = new JSONObject();
        payload.put("content", content);
        if (targetAgent != null && !targetAgent.isEmpty()) {
            payload.put("targetAgent", targetAgent);
        }
        if (sessionId != null && !sessionId.isEmpty()) {
            payload.put("sessionId", sessionId);
        } else {
            payload.put("projectName", "AIComp Android");
        }
        socket.emit("chat:message", payload);
    }

    public void disconnect() {
        if (socket != null) {
            socket.disconnect();
            socket.off();
            socket = null;
        }
    }

    private JSONObject firstObject(Object[] args) {
        return args != null && args.length > 0 && args[0] instanceof JSONObject
                ? (JSONObject) args[0] : new JSONObject();
    }

    private JSONArray firstArray(Object[] args) {
        return args != null && args.length > 0 && args[0] instanceof JSONArray
                ? (JSONArray) args[0] : new JSONArray();
    }
}
