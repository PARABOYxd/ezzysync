import api from './api';

export const whatsappWebService = {
  getStatus: async () => {
    const res = await api.get('/whatsapp-web/status');
    return res.data;
  },

  /** Both channels, what a reply will actually use, and the AI's remit. */
  getConnectionOverview: async () => {
    const res = await api.get('/whatsapp-web/overview');
    return res.data;
  },

  connect: async ({ fresh = false } = {}) => {
    const res = await api.post('/whatsapp-web/connect', { fresh });
    return res.data;
  },

  disconnect: async () => {
    const res = await api.post('/whatsapp-web/disconnect');
    return res.data;
  },

  /** Applies an AI on/off decision to every existing chat - the tenant
   * default only governs chats created after it is set. */
  setAiForAllChats: async (enabled) => {
    const res = await api.post('/whatsapp-web/ai-all-chats', { enabled });
    return res.data;
  },

  toggleAiAutopilot: async (enabled) => {
    const res = await api.post('/whatsapp-web/toggle-autopilot', { enabled });
    return res.data;
  },

  setIgnoreSavedContacts: async (enabled) => {
    const res = await api.post('/whatsapp-web/ignore-saved-contacts', { enabled });
    return res.data;
  },

  listChats: async (searchOrOpts = '', opts = {}) => {
    const isObj = typeof searchOrOpts === 'object' && searchOrOpts !== null;
    const raw = isObj ? searchOrOpts : { search: searchOrOpts || '', ...opts };
    const {
      search = '',
      limit,
      offset,
      filter,
      focusNoTrip,
      focusNoDate,
      focusSoon,
      focusPast,
      agentFilter,
      includeCounts,
    } = raw;

    const params = {};
    if (search) params.search = search;
    if (limit) params.limit = limit;
    if (offset) params.offset = offset;
    if (filter && filter !== 'all') params.filter = filter;
    if (focusNoTrip) params.focusNoTrip = 'true';
    if (focusNoDate) params.focusNoDate = 'true';
    if (focusSoon) params.focusSoon = 'true';
    if (focusPast) params.focusPast = 'true';
    if (agentFilter) params.agentFilter = agentFilter;
    if (includeCounts === false) params.includeCounts = 'false';

    const res = await api.get('/whatsapp-web/chats', { params });
    return res.data;
  },

  /** Newest page of a thread, or the page before message `before`. */
  getChatMessages: async (chatId, { limit, before } = {}) => {
    const params = {};
    if (limit) params.limit = limit;
    if (before) params.before = before;
    const res = await api.get(`/whatsapp-web/chats/${chatId}/messages`, { params });
    return res.data;
  },

  createLeadFromChat: async (chatId) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/create-lead`);
    return res.data;
  },

  // `files` accepts a single File or an array - the backend takes up to 8.
  sendMessage: async (chatId, messageText, files = null, { isVoiceNote = false, replyToMessageId = null } = {}) => {
    const list = files ? (Array.isArray(files) ? files : [files]) : [];

    if (list.length) {
      const formData = new FormData();
      list.forEach((f) => formData.append('files', f));
      if (messageText) formData.append('messageText', messageText);
      if (isVoiceNote) formData.append('isVoiceNote', 'true');
      if (replyToMessageId) formData.append('replyToMessageId', replyToMessageId);
      const res = await api.post(`/whatsapp-web/chats/${chatId}/send`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data;
    }

    const res = await api.post(`/whatsapp-web/chats/${chatId}/send`, {
      messageText,
      ...(replyToMessageId ? { replyToMessageId } : {}),
    });
    return res.data;
  },

  forwardMessages: async (messageIds, targetChatIds) => {
    const res = await api.post('/whatsapp-web/messages/forward', { messageIds, targetChatIds });
    return res.data;
  },

  deleteMessages: async (chatId, messageIds, { forEveryone = true } = {}) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/messages/delete`, { messageIds, forEveryone });
    return res.data;
  },

  editMessage: async (chatId, messageId, messageText) => {
    const res = await api.patch(`/whatsapp-web/chats/${chatId}/messages/${messageId}`, { messageText });
    return res.data;
  },

  pinChat: async (chatId, pinned = true) => {
    const res = await api.patch(`/whatsapp-web/chats/${chatId}/pin`, { pinned });
    return res.data;
  },

  markChatUnread: async (chatId, unreadCount = 1) => {
    const res = await api.patch(`/whatsapp-web/chats/${chatId}/unread`, { unreadCount });
    return res.data;
  },

  addInternalNote: async (chatId, noteText) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/internal-note`, { noteText });
    return res.data;
  },

  toggleChatAi: async (chatId, enabled) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/toggle-ai`, { enabled });
    return res.data;
  },

  aiSuggest: async (chatId, { mode = 'suggest', draft = '' } = {}) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/ai-suggest`, { mode, draft });
    return res.data;
  },

  listQuickReplies: async () => {
    const res = await api.get('/whatsapp-web/quick-replies');
    return res.data;
  },

  sendItineraryPdf: async (chatId, tripName, itineraryText = '', quotationId = null) => {
    const res = await api.post('/whatsapp-web/send-itinerary-pdf', { chatId, tripName, itineraryText, quotationId });
    return res.data;
  },

  sendStayPhotos: async (chatId, { hotelId, photoUrls, caption = '' }) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/send-stay-photos`, { hotelId, photoUrls, caption });
    return res.data;
  },

  startChat: async (phone, message = '', { createIfMissing = false } = {}) => {
    const res = await api.post('/whatsapp-web/start-chat', { phone, message, createIfMissing });
    return res.data;
  },

  deleteChat: async (chatId) => {
    const res = await api.delete(`/whatsapp-web/chats/${chatId}`);
    return res.data;
  },

  /** Ready-made messages, for a chat whose 24-hour window has closed. */
  listTemplates: async () => {
    const res = await api.get('/whatsapp-web/templates');
    return res.data;
  },

  sendTemplate: async (chatId, templateId) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/send-template`, { templateId });
    return res.data;
  },

  assignChat: async (chatId, assignedTo) => {
    const res = await api.patch(`/whatsapp-web/chats/${chatId}/assign`, { assignedTo });
    return res.data;
  },

  addChatFollowUp: async (chatId, payload) => {
    const res = await api.post(`/whatsapp-web/chats/${chatId}/follow-ups`, payload);
    return res.data;
  },

  getChatFollowUps: async (chatId) => {
    const res = await api.get(`/whatsapp-web/chats/${chatId}/follow-ups`);
    return res.data;
  },
};
