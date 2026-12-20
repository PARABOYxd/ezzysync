import api from './api';
import {
  fetchWithTenantCache,
  getTenantCache,
  invalidateTenantCache,
  setTenantCache,
} from '../utils/tenantCache';

const SETTINGS_CACHE_NS = 'settings';
const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000;
const PUBLIC_LEAD_KEY_NS = 'public_lead_key';

export const getCachedSettings = () => getTenantCache(SETTINGS_CACHE_NS, SETTINGS_CACHE_TTL_MS);

export const invalidateSettingsCache = () => {
  invalidateTenantCache(SETTINGS_CACHE_NS);
};

export const getSettings = (options = {}) =>
  fetchWithTenantCache(
    SETTINGS_CACHE_NS,
    SETTINGS_CACHE_TTL_MS,
    () => api.get('/settings').then((r) => r.data.settings),
    { forceRefresh: Boolean(options?.forceRefresh) }
  );

export const updateSettings = (payload) =>
  api.put('/settings', payload).then((r) => {
    const updated = r.data.settings;
    setTenantCache(SETTINGS_CACHE_NS, updated);
    return updated;
  });

export const getPublicLeadKey = (options = {}) =>
  fetchWithTenantCache(
    PUBLIC_LEAD_KEY_NS,
    SETTINGS_CACHE_TTL_MS,
    () => api.get('/settings/lead-capture-key').then((r) => r.data.publicLeadKey),
    { forceRefresh: Boolean(options?.forceRefresh) }
  );

export const regeneratePublicLeadKey = () =>
  api.post('/settings/lead-capture-key/regenerate').then((r) => {
    const key = r.data.publicLeadKey;
    setTenantCache(PUBLIC_LEAD_KEY_NS, key);
    return key;
  });

export const requestWhatsappSetup = (payload) =>
  api.post('/settings/whatsapp-request', payload).then((r) => r.data);

export const connectWhatsappEmbedded = (payload) =>
  api.post('/settings/whatsapp/embedded-signup', payload).then((r) => {
    if (r.data?.settings) setTenantCache(SETTINGS_CACHE_NS, r.data.settings);
    else invalidateSettingsCache();
    return r.data;
  });

export const disconnectWhatsapp = () =>
  api.post('/settings/whatsapp/disconnect').then((r) => {
    if (r.data?.settings) setTenantCache(SETTINGS_CACHE_NS, r.data.settings);
    else invalidateSettingsCache();
    return r.data;
  });
