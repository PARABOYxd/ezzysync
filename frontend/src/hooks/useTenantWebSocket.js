import { useEffect, useRef } from 'react';
import { useAuth } from './useAuth.jsx';
import { API_BASE_URL } from '../services/api';

let sharedSocket = null;
let activeTenantId = null;
const listeners = new Set();
let reconnectTimer = null;
let reconnectAttempt = 0;

const BACKOFF_STEPS_MS = [4000, 8000, 16000, 32000, 60000];

/**
 * Resolves the WebSocket endpoint from the configured backend API URL so
 * Vercel-hosted frontends connect to the backend host rather than themselves.
 */
export function resolveWebSocketUrl() {
  try {
    if (/^https?:\/\//i.test(API_BASE_URL)) {
      return `${API_BASE_URL.replace(/^http/i, 'ws').replace(/\/api\/?$/, '')}/ws`;
    }
  } catch {
    // fall back to current origin
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function closeSharedSocket() {
  clearReconnectTimer();
  const sock = sharedSocket;
  sharedSocket = null;
  if (sock) {
    sock.onopen = null;
    sock.onmessage = null;
    sock.onerror = null;
    sock.onclose = null;
    try {
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close(1000, 'Session reset');
      }
    } catch {
      // ignore
    }
  }
}

function connectSocket() {
  if (!activeTenantId || listeners.size === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (sharedSocket && (sharedSocket.readyState === WebSocket.OPEN || sharedSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const wsUrl = resolveWebSocketUrl();
  const targetTenantId = activeTenantId;

  try {
    const socket = new WebSocket(wsUrl);
    sharedSocket = socket;

    socket.onopen = () => {
      reconnectAttempt = 0;
      if (socket.readyState === WebSocket.OPEN && activeTenantId === targetTenantId) {
        socket.send(JSON.stringify({ type: 'join', tenantId: targetTenantId }));
      }
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        listeners.forEach((l) => {
          try {
            l(data);
          } catch (e) {
            console.error('Error in websocket listener:', e);
          }
        });
      } catch (err) {
        console.error('WebSocket message parse error', err);
      }
    };

    socket.onclose = () => {
      if (sharedSocket === socket) {
        sharedSocket = null;
      }
      clearReconnectTimer();
      if (listeners.size === 0 || !activeTenantId || activeTenantId !== targetTenantId) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      const delay = BACKOFF_STEPS_MS[Math.min(reconnectAttempt, BACKOFF_STEPS_MS.length - 1)];
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(connectSocket, delay);
    };

    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
    };
  } catch {
    // ignore
  }
}

export function useTenantWebSocket(onMessage) {
  const { user } = useAuth();
  const onMessageRef = useRef(onMessage);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    const nextTenantId = user?.tenantId ? String(user.tenantId) : null;
    if (!nextTenantId) {
      if (activeTenantId) {
        activeTenantId = null;
        reconnectAttempt = 0;
        closeSharedSocket();
      }
      return;
    }

    if (activeTenantId && activeTenantId !== nextTenantId) {
      reconnectAttempt = 0;
      closeSharedSocket();
    }
    activeTenantId = nextTenantId;

    const listener = (data) => {
      if (onMessageRef.current) {
        onMessageRef.current(data);
      }
    };
    listeners.add(listener);

    const handleResume = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!sharedSocket || sharedSocket.readyState === WebSocket.CLOSED) {
        reconnectAttempt = 0;
        clearReconnectTimer();
        connectSocket();
      }
    };

    const handlePageHide = () => {
      closeSharedSocket();
    };

    window.addEventListener('online', handleResume);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleResume);
    connectSocket();

    return () => {
      listeners.delete(listener);
      window.removeEventListener('online', handleResume);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleResume);
      if (listeners.size === 0) {
        activeTenantId = null;
        reconnectAttempt = 0;
        closeSharedSocket();
      }
    };
  }, [user?.tenantId]);
}
