const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { initDb } = require('./db');
const { login, me, requireSuperAdmin } = require('./auth');
const apiRoutes = require('./routes');
const monitorRoutes = require('./monitor/routes');
const { startAiSnapshots } = require('./monitor/aiSnapshots');
const leadsRoutes = require('./leads/routes');
const { initLeadsSchema } = require('./leads/schema');
const whatsapp = require('./leads/whatsapp');
const leads = require('./leads/service');

const app = express();
const PORT = process.env.PORT || 5005;

// Middleware
// ALLOWED_ORIGINS: comma-separated list, e.g. "https://admin.ezzysync.com,http://localhost:5174"
// If unset, all origins are allowed (local dev only — always set it in production).
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: allowedOrigins.length ? allowedOrigins : true,
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'EzzySync Master Admin Backend', time: new Date().toISOString() });
});

// Auth endpoints
app.post('/api/auth/login', login);
app.get('/api/auth/me', requireSuperAdmin, me);

// Master Admin Data & Operation Routes
app.use('/api/monitor', monitorRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api', apiRoutes);

// Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

// Boot Server & Initialize DB
async function startServer() {
  await initDb();
  app.listen(PORT, () => {
    console.log(`🚀 [AdminBE] Super Admin Backend listening on port ${PORT}`);
    console.log(`🔗 API Base: http://localhost:${PORT}/api`);
  });
  startAiSnapshots();

  // The leads inbox must never keep the rest of the admin panel from working.
  try {
    await initLeadsSchema();
    leads.startAutomation();
    await whatsapp.resume();
  } catch (err) {
    console.error('❌ [Leads] Could not start the leads inbox:', err);
  }
}

// A deploy stops the old server: save WhatsApp's keys and hang up, so the new one can take over.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    setTimeout(() => process.exit(0), 5000).unref();
    Promise.allSettled([whatsapp.shutdown(), leads.stopAutomation()]).finally(() => process.exit(0));
  });
}

startServer();
