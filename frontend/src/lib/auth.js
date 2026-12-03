import { apiRequest, setToken, removeToken, getToken, setWorkspaceRole } from './api';

export async function studentSignIn(email, password) {
  try {
    const data = await apiRequest('/auth/student/login', 'POST', { email, password });
    if (data.token) {
      setToken(data.token);
      setWorkspaceRole('Student');
    }
    return { session: { token: data.token, user: data.profile }, profile: data.profile, role: 'Student' };
  } catch (err) {
    return { error: err };
  }
}

export async function studentSignUp({ email, password, firstName, lastName, roomNo, hostelId, phone }) {
  try {
    const data = await apiRequest('/auth/student/register', 'POST', {
      email,
      password,
      firstName,
      lastName,
      roomNo,
      hostelId: parseInt(hostelId, 10),
      phone,
    });
    if (data.token) {
      setToken(data.token);
      setWorkspaceRole('Student');
    }
    return { session: { token: data.token, user: data.profile }, profile: data.profile, role: 'Student' };
  } catch (err) {
    return { error: err };
  }
}

export async function staffSignIn(email, password) {
  try {
    const data = await apiRequest('/auth/staff/login', 'POST', { email, password });
    if (data.token) {
      setToken(data.token);
      setWorkspaceRole(data.role);
    }
    return { session: { token: data.token, user: data.profile }, profile: data.profile, role: data.role };
  } catch (err) {
    return { error: err };
  }
}

export async function signOut() {
  removeToken();
  setWorkspaceRole('');
  return { error: null };
}

export async function getSession() {
  const token = getToken();
  if (!token) return { session: null, user: null, role: null };
  try {
    const data = await apiRequest('/auth/me', 'GET', null, { silent: true });
    return { session: { token }, user: data.user, role: data.role };
  } catch (err) {
    removeToken();
    return { session: null, user: null, role: null };
  }
}
