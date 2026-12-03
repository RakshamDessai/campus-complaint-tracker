import React, { createContext, useContext, useEffect, useState } from 'react';
import { getSession, signOut } from '../lib/auth';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession]   = useState(null);
  const [user, setUser]         = useState(null);
  const [profile, setProfile]   = useState(null);
  const [role, setRole]         = useState(null);
  const [loading, setLoading]   = useState(true);

  async function checkAuth() {
    setLoading(true);
    try {
      const result = await getSession();
      if (result && result.session && result.user) {
        setSession(result.session);
        setUser(result.user);
        setProfile(result.user);
        setRole(result.role);
      } else {
        setSession(null);
        setUser(null);
        setProfile(null);
        setRole(null);
      }
    } catch (e) {
      console.error('checkAuth error:', e);
      setSession(null);
      setUser(null);
      setProfile(null);
      setRole(null);
    } finally {
      setLoading(false);
    }
  }

  function loginUser(token, userProfile, userRole) {
    const sess = { token, user: userProfile };
    setSession(sess);
    setUser(userProfile);
    setProfile(userProfile);
    setRole(userRole);
    setLoading(false);
  }

  async function logout() {
    try {
      await signOut();
    } catch (e) {
      console.error('Logout error:', e);
    } finally {
      setSession(null);
      setUser(null);
      setProfile(null);
      setRole(null);
      setLoading(false);
    }
  }

  useEffect(() => {
    checkAuth();

    const handleUnauthorized = () => {
      setSession(null);
      setUser(null);
      setProfile(null);
      setRole(null);
      setLoading(false);
    };

    const handleStorage = (e) => {
      if (e.key === 'campus_auth_token') {
        checkAuth();
      }
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return (
    <AuthContext.Provider value={{ session, user, profile, role, loading, setSession, setProfile, setRole, refreshAuth: checkAuth, loginUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
