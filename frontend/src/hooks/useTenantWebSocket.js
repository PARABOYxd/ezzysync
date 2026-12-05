import { useEffect, useRef } from 'react';
import { useAuth } from './useAuth.jsx';
import { API_BASE_URL } from '../services/api';

let sharedSocket = null;
const listeners = new Set();
let reconnectTimer = null;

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

export function useTenantWebSocket(onMessage) {
  const { user } = useAuth();
  const onMessageRef = useRef(onMessage);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!user?.tenantId) return;

    const listener = (data) => {
      if (onMessageRef.current) {
        onMessageRef.current(data);
      }
    };
    listeners.add(listener);

    function connect() {
      if (sharedSocket && (sharedSocket.readyState === WebSocket.OPEN || sharedSocket.readyState === WebSocket.CONNECTING)) {
        return;
      }

      const wsUrl = resolveWebSocketUrl();

      try {
        sharedSocket = new WebSocket(wsUrl);

        sharedSocket.onopen = () => {
          if (sharedSocket?.readyState === WebSocket.OPEN) {
            sharedSocket.send(JSON.stringify({ type: 'join', tenantId: user.tenantId }));
          }
        };

        sharedSocket.onmessage = (event) => {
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

        sharedSocket.onclose = () => {
          sharedSocket = null;
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(connect, 4000);
        };

        sharedSocket.onerror = () => {
          try {
            sharedSocket?.close();
          } catch {
            // ignore
          }
        };
      } catch (err) {
        // ignore
      }
    }

    connect();

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };
  }, [user?.tenantId]);
}
