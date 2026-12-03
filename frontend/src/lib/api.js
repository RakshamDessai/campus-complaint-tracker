// Frontend API Client connecting to Node.js Backend Server
const API_URL = import.meta.env.VITE_BACKEND_URL || 'https://campus-complaint-backend-1ndy.onrender.com/api';

// Helper for storing / retrieving JWT token & workspace preview role
export const getToken = () => localStorage.getItem('campus_auth_token');
export const setToken = (token) => localStorage.setItem('campus_auth_token', token);
export const removeToken = () => localStorage.removeItem('campus_auth_token');

export const getWorkspaceRole = () => sessionStorage.getItem('campus_workspace_role') || '';
export const setWorkspaceRole = (role) => {
  if (role) sessionStorage.setItem('campus_workspace_role', role);
  else sessionStorage.removeItem('campus_workspace_role');
};

async function fetchWithTimeout(url, config, timeoutMs = 25000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...config, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function apiRequest(endpoint, method = 'GET', body = null, options = {}) {
  const startTime = performance.now();
  const headers = {
    'Content-Type': 'application/json',
  };

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config = { method, headers };
  if (body) {
    config.body = JSON.stringify(body);
  }

  let data = null;
  let status = 0;
  let errorMsg = null;

  try {
    let res;
    try {
      res = await fetchWithTimeout(`${API_URL}${endpoint}`, config, 25000);
    } catch (firstErr) {
      // One gentle retry in case Render free-tier server just woke up or aborted briefly
      res = await fetchWithTimeout(`${API_URL}${endpoint}`, config, 30000);
    }

    status = res.status;
    const rawText = await res.text();
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { error: res.ok ? 'Invalid server response format' : `Server waking up (HTTP ${status}). Please try again in a moment.` };
    }

    if (!res.ok) {
      if (status === 401 && token && !endpoint.startsWith('/auth/student/login') && !endpoint.startsWith('/auth/staff/login') && !endpoint.startsWith('/auth/student/register')) {
        removeToken();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('auth:unauthorized'));
        }
      }
      errorMsg = data?.error || `Request failed (HTTP ${status})`;
      const err = new Error(errorMsg);
      err.status = status;
      err.data = data;
      throw err;
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      errorMsg = 'Server took too long to respond (Render cold start). Please retry once more.';
      throw new Error(errorMsg);
    }
    errorMsg = err.message || 'Network connection error. Please check your connection.';
    throw err;
  } finally {
    const durationMs = Math.round(performance.now() - startTime);
    if (typeof window !== 'undefined' && !options.silent) {
      window.dispatchEvent(
        new CustomEvent('dbms:query-executed', {
          detail: {
            id: Date.now() + Math.random(),
            endpoint,
            method,
            status,
            durationMs,
            sql: data?.sql || null,
            inspectorEvents: data?.inspectorEvents || null,
            demoDayOffset: data?.demoDayOffset,
            errorMsg,
            timestamp: new Date().toLocaleTimeString(),
            success: !errorMsg,
          },
        })
      );
    }
  }
}
