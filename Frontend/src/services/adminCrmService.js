import api from './api';

/**
 * Customer-support lists (Admin > User Management > All Users / All Customers), their tags and
 * priorities, and the Excel upload / download.
 */

const unwrap = (res) => res.data;
const fail = (error, fallback) => {
  throw error.response?.data || { message: fallback };
};

/** Starts a browser download from a response that carries a file. */
const saveFile = (blob, fallbackName, headers = {}) => {
  const match = /filename="?([^"]+)"?/.exec(headers['content-disposition'] || '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = match?.[1] || fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const adminCrmService = {
  /** One page of the list. `segment` is 'users' (no completed job yet) or 'customers'. */
  list: async (params) => {
    try { return unwrap(await api.get('/admin/crm/people', { params })); }
    catch (e) { return fail(e, 'Failed to load the list'); }
  },

  /** How many people are in each of the two lists, under the filters in use. */
  stats: async (params) => {
    try { return unwrap(await api.get('/admin/crm/people/stats', { params })); }
    catch (e) { return fail(e, 'Failed to load the counts'); }
  },

  searchDetails: async (phone, offsets = {}) => {
    try { return unwrap(await api.get('/admin/crm/search-details', { params: { phone, ...offsets } })); }
    catch (e) { return fail(e, 'Could not find platform details'); }
  },

  create: async (payload) => {
    try { return unwrap(await api.post('/admin/crm/people', payload)); }
    catch (e) { return fail(e, 'Could not add this person'); }
  },

  update: async (id, payload) => {
    try { return unwrap(await api.put(`/admin/crm/people/${id}`, payload)); }
    catch (e) { return fail(e, 'Could not save'); }
  },

  /** IVR numbers: the people who ring customers, one zone each. */
  ivr: {
    /** the users / vendors assigned to one number */
    people: async (id) => {
      try { return unwrap(await api.get(`/admin/crm/ivr/${id}/people`)); }
      catch (e) { return fail(e, 'Failed to load the assigned people'); }
    },
    /** zone admins of the given zones (to pick whose line a number is) */
    zoneAdmins: async (zoneIds) => {
      try { return unwrap(await api.get('/admin/crm/ivr/zone-admins', { params: { zoneIds: (zoneIds || []).join(',') } })); }
      catch (e) { return fail(e, 'Failed to load the zone admins'); }
    },
    list: async (params) => {
      try { return unwrap(await api.get('/admin/crm/ivr', { params })); }
      catch (e) { return fail(e, 'Failed to load the IVR numbers'); }
    },
    create: async (payload) => {
      try { return unwrap(await api.post('/admin/crm/ivr', payload)); }
      catch (e) { return fail(e, 'Could not add the number'); }
    },
    update: async (id, payload) => {
      try { return unwrap(await api.put(`/admin/crm/ivr/${id}`, payload)); }
      catch (e) { return fail(e, 'Could not save'); }
    },
    remove: async (id) => {
      try { return unwrap(await api.delete(`/admin/crm/ivr/${id}`)); }
      catch (e) { return fail(e, 'Could not remove it'); }
    },
    /** Point the people ticked in the list at one number (null clears it). */
    assign: async (userIds, ivrAgentId) => {
      try { return unwrap(await api.post('/admin/crm/people/assign-ivr', { userIds, ivrAgentId })); }
      catch (e) { return fail(e, 'Could not assign them'); }
    },
    /** The same for the vendors ticked in the Signup / Active Vendors list. */
    assignVendors: async (vendorIds, ivrAgentId) => {
      try { return unwrap(await api.post('/admin/crm/vendors/assign-ivr', { vendorIds, ivrAgentId })); }
      catch (e) { return fail(e, 'Could not assign them'); }
    }
  },

  /** Signup Vendors / Active Vendors: the same support lists as Users / Customers, for vendors. */
  vendors: {
    list: async (params) => {
      try { return unwrap(await api.get('/admin/crm/vendors', { params })); }
      catch (e) { return fail(e, 'Failed to load the vendor list'); }
    },
    stats: async (params) => {
      try { return unwrap(await api.get('/admin/crm/vendors/stats', { params })); }
      catch (e) { return fail(e, 'Failed to load the counts'); }
    },
    update: async (id, payload) => {
      try { return unwrap(await api.put(`/admin/crm/vendors/${id}`, payload)); }
      catch (e) { return fail(e, 'Could not save'); }
    },
    markContacted: async (id, payload = {}) => {
      try { return unwrap(await api.post(`/admin/crm/vendors/${id}/contacted`, payload)); }
      catch (e) { return fail(e, 'Could not save the call'); }
    },
    /** IVR click-to-call: ring the agent (ivrAgentId, else the vendor's default) first, then the vendor. */
    call: async (id, ivrAgentId) => {
      try { return unwrap(await api.post(`/admin/crm/vendors/${id}/call`, ivrAgentId ? { ivrAgentId } : {})); }
      catch (e) { return fail(e, 'Could not start the call'); }
    },
    history: async (id) => {
      try { return unwrap(await api.get(`/admin/crm/vendors/${id}/history`)); }
      catch (e) { return fail(e, 'Failed to load the history'); }
    },
    exportList: async (params) => {
      try {
        const res = await api.get('/admin/crm/vendors/export', { params, responseType: 'blob', timeout: 120000 });
        saveFile(res.data, `doormeets-${params.segment || 'signups'}-vendors.xlsx`, res.headers);
      } catch (e) { return fail(e, 'Could not download the list'); }
    }
  },

  /** The calling plan: who to ring, on which day. */
  callPlan: {
    list: async (params) => {
      try { return unwrap(await api.get('/admin/crm/call-plan', { params })); }
      catch (e) { return fail(e, 'Failed to load the call plan'); }
    },
    /** The other days: what is coming up, and what was missed. */
    days: async (type) => {
      try { return unwrap(await api.get('/admin/crm/call-plan/days', { params: { type } })); }
      catch (e) { return fail(e, 'Failed to load the days'); }
    },
    /** How many calls are still to make today: { user, vendor, total }. */
    summary: async () => {
      try { return unwrap(await api.get('/admin/crm/call-plan/summary')); }
      catch (e) { return fail(e, 'Failed to load the count'); }
    },
    /** Give the ticked calls to an IVR number (ivrId = null takes them back). */
    assign: async (ids, ivrId) => {
      try { return unwrap(await api.post('/admin/crm/call-plan/assign', { ids, ivrId: ivrId || null })); }
      catch (e) { return fail(e, 'Could not assign the calls'); }
    },
    initiateCall: async (id) => {
      try { return unwrap(await api.post(`/admin/crm/call-plan/${id}/call`)); }
      catch (e) { return fail(e, 'Could not start the call'); }
    },
    update: async (id, payload) => {
      try { return unwrap(await api.put(`/admin/crm/call-plan/${id}`, payload)); }
      catch (e) { return fail(e, 'Could not save'); }
    },
    import: async (file, { mode = 'preview', defaultDate, defaultType, createMissing = true } = {}) => {
      const form = new FormData();
      form.append('file', file);
      if (defaultDate) form.append('defaultDate', defaultDate);
      if (defaultType) form.append('defaultType', defaultType);
      form.append('createMissing', String(createMissing));
      try { return unwrap(await api.post('/admin/crm/call-plan/import', form, { params: { mode }, timeout: 120000 })); }
      catch (e) { return fail(e, 'Could not read the file'); }
    },
    downloadTemplate: async (type = 'user') => {
      try {
        const res = await api.get('/admin/crm/call-plan/template', { params: { type }, responseType: 'blob' });
        saveFile(res.data, `doormeets-${type}-call-plan.xlsx`, res.headers);
      } catch (e) { return fail(e, 'Could not download the sample file'); }
    }
  },

  /** The CRM Logs page: calls and changes across everyone the admin may see. */
  logs: async (params) => {
    try { return unwrap(await api.get('/admin/crm/logs', { params })); }
    catch (e) { return fail(e, 'Failed to load the CRM logs'); }
  },

  /** Who appears in the logs, for the "Done by" filter. */
  logAdmins: async () => {
    try { return unwrap(await api.get('/admin/crm/logs/admins')); }
    catch (e) { return fail(e, 'Failed to load the admin list'); }
  },

  /** Every call and change made on this person, newest first. */
  history: async (id) => {
    try { return unwrap(await api.get(`/admin/crm/people/${id}/history`)); }
    catch (e) { return fail(e, 'Failed to load the history'); }
  },

  /** IVR click-to-call: ring the agent (ivrAgentId, else the person's default) first, then the customer. */
  callPerson: async (id, ivrAgentId) => {
    try { return unwrap(await api.post(`/admin/crm/people/${id}/call`, ivrAgentId ? { ivrAgentId } : {})); }
    catch (e) { return fail(e, 'Could not start the call'); }
  },

  /** Support pressed Call: remember when, and optionally the note / next call date. */
  markContacted: async (id, payload = {}) => {
    try { return unwrap(await api.post(`/admin/crm/people/${id}/contacted`, payload)); }
    catch (e) { return fail(e, 'Could not save the call'); }
  },

  /** The services the chosen zone sells (no zone = everything). */
  zoneServices: async (zoneId) => {
    try { return unwrap(await api.get('/admin/crm/zone-services', { params: zoneId ? { zoneId } : {} })); }
    catch (e) { return fail(e, 'Failed to load services'); }
  },

  tags: {
    list: async () => {
      try { return unwrap(await api.get('/admin/crm/tags')); }
      catch (e) { return fail(e, 'Failed to load tags'); }
    },
    create: async (payload) => {
      try { return unwrap(await api.post('/admin/crm/tags', payload)); }
      catch (e) { return fail(e, 'Could not create it'); }
    },
    update: async (id, payload) => {
      try { return unwrap(await api.put(`/admin/crm/tags/${id}`, payload)); }
      catch (e) { return fail(e, 'Could not save'); }
    },
    remove: async (id, force = false) => {
      try { return unwrap(await api.delete(`/admin/crm/tags/${id}`, { params: force ? { force: 'true' } : {} })); }
      catch (e) { return fail(e, 'Could not delete'); }
    }
  },

  /** Reads the sheet without saving anything (mode 'preview'), or saves it (mode 'commit'). */
  import: async (file, { mode = 'preview', createMissingTags = true } = {}) => {
    const form = new FormData();
    form.append('file', file);
    form.append('createMissingTags', String(createMissingTags));
    try {
      return unwrap(await api.post('/admin/crm/people/import', form, { params: { mode }, timeout: 120000 }));
    } catch (e) {
      return fail(e, 'Could not read the file');
    }
  },

  downloadTemplate: async () => {
    try {
      const res = await api.get('/admin/crm/people/template', { responseType: 'blob' });
      saveFile(res.data, 'doormeets-users-template.xlsx', res.headers);
    } catch (e) { return fail(e, 'Could not download the sample file'); }
  },

  // mode 'latest' = only people who are new or changed since the last export; 'all' = everyone.
  // Returns { rows }; a Latest export with nothing new is not saved (rows = 0).
  exportList: async (params) => {
    try {
      const res = await api.get('/admin/crm/people/export', { params, responseType: 'blob', timeout: 120000 });
      const rows = Number(res.headers['x-export-rows']);
      if (params.mode === 'latest' && rows === 0) return { rows: 0 };
      saveFile(res.data, `doormeets-${params.segment || 'users'}.xlsx`, res.headers);
      return { rows: Number.isFinite(rows) ? rows : null };
    } catch (e) { return fail(e, 'Could not download the list'); }
  },
  /** count the whole current list as already shared (no file) */
  markExported: async (params) => {
    try { return unwrap(await api.post('/admin/crm/people/mark-exported', null, { params })); }
    catch (e) { return fail(e, 'Could not mark the list'); }
  },
  /** the Google Sheet (for the ads person): is it connected, update one row, fill it with everyone */
  sheetStatus: async () => {
    try { return unwrap(await api.get('/admin/crm/sheet/status')); }
    catch (e) { return fail(e, 'Could not read the sheet status'); }
  },
  sheetSync: async (id) => {
    try { return unwrap(await api.post(`/admin/crm/people/${id}/sheet-sync`)); }
    catch (e) { return fail(e, 'Could not update the Google Sheet'); }
  },
  sheetSyncVendor: async (id) => {
    try { return unwrap(await api.post(`/admin/crm/vendors/${id}/sheet-sync`)); }
    catch (e) { return fail(e, 'Could not update the Google Sheet'); }
  },
  sheetPushAllVendors: async () => {
    try { return unwrap(await api.post('/admin/crm/sheet/push-all-vendors', null, { timeout: 180000 })); }
    catch (e) { return fail(e, 'Could not write the Google Sheet'); }
  },
  sheetPushAll: async () => {
    try { return unwrap(await api.post('/admin/crm/sheet/push-all', null, { timeout: 180000 })); }
    catch (e) { return fail(e, 'Could not write the Google Sheet'); }
  },
  /** put one person in the next Latest info export */
  sync: async (id) => {
    try { return unwrap(await api.post(`/admin/crm/people/${id}/sync`)); }
    catch (e) { return fail(e, 'Could not sync'); }
  }
};

export default adminCrmService;
