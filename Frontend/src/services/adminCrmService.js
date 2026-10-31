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

  create: async (payload) => {
    try { return unwrap(await api.post('/admin/crm/people', payload)); }
    catch (e) { return fail(e, 'Could not add this person'); }
  },

  update: async (id, payload) => {
    try { return unwrap(await api.put(`/admin/crm/people/${id}`, payload)); }
    catch (e) { return fail(e, 'Could not save'); }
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

  exportList: async (params) => {
    try {
      const res = await api.get('/admin/crm/people/export', { params, responseType: 'blob', timeout: 120000 });
      saveFile(res.data, `doormeets-${params.segment || 'users'}.xlsx`, res.headers);
    } catch (e) { return fail(e, 'Could not download the list'); }
  }
};

export default adminCrmService;
