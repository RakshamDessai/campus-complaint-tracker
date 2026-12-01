// Frontend API Client connecting to Node.js Backend Server
const API_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000/api';

// Helper for storing / retrieving JWT token
export const getToken = () => localStorage.getItem('campus_auth_token');
export const setToken = (token) => localStorage.setItem('campus_auth_token', token);
export const removeToken = () => localStorage.removeItem('campus_auth_token');

export async function apiRequest(endpoint, method = 'GET', body = null) {
  const headers = {
    'Content-Type': 'application/json',
  };

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config = {
    method,
    headers,
  };

  if (body) {
    config.body = JSON.stringify(body);
  }

  const res = await fetch(`${API_URL}${endpoint}`, config);
  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || 'Server request failed');
  }

  return data;
}
