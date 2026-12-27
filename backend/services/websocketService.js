let ws;
try {
  ws = require('ws');
} catch (e) {
  // ws optional or fallback
}
const logger = require('../utils/logger');
const { invalidateTenantChatCounts } = require('./whatsappChatCountsCache');

const CHAT_COUNT_INVALIDATING_PREFIXES = ['WHATSAPP_', 'LEAD_', 'BOOKING_', 'FOLLOW_UP_'];

let wss;
const clients = new Set();

function init(server) {
  if (!ws) {
    logger.warn('WebSocket library (ws) not available.');
    return;
  }
  wss = new ws.Server({ server });
  logger.info('WebSocket Server initialized.');

  wss.on('connection', (socket) => {
    logger.info('WebSocket connection established.');
    clients.add(socket);

    socket.on('message', (message) => {
      try {
        const data = JSON.parse(message);
        if (data.type === 'join' && data.tenantId) {
          socket.tenantId = data.tenantId;
          logger.info(`WebSocket client joined tenant: ${data.tenantId}`);
        }
      } catch (err) {
        logger.error({ err }, 'Error parsing WebSocket message');
      }
    });

    socket.on('close', () => {
      logger.info('WebSocket connection closed.');
      clients.delete(socket);
    });

    socket.on('error', (err) => {
      logger.error({ err }, 'WebSocket error');
      clients.delete(socket);
    });
  });
}

function broadcastToTenant(tenantId, data) {
  const type = String(data?.type || '');
  if (tenantId && CHAT_COUNT_INVALIDATING_PREFIXES.some((p) => type.startsWith(p))) {
    invalidateTenantChatCounts(tenantId);
  }
  if (!wss) {
    logger.warn('WebSocket server not initialized; cannot broadcast.');
    return;
  }
  const payload = JSON.stringify(data);
  clients.forEach((client) => {
    if (client.readyState === ws.OPEN && client.tenantId === tenantId) {
      client.send(payload);
    }
  });
}

module.exports = {
  init,
  broadcastToTenant,
};
