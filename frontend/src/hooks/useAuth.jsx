import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import * as authService from '../services/authService';
import { clearAllTenantCaches } from '../utils/tenantCache';

const AuthContext = createContext(null);

function readStoredUser() {
  try {
    const stored = localStorage.getItem('hf_user');
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => readStoredUser());
  // If both a JWT and cached user profile exist in localStorage, let the shell
  // render immediately while /auth/me revalidates permissions in the background.
  const [loading, setLoading] = useState(() => {
    const hasToken = Boolean(localStorage.getItem('hf_token'));
    const hasCachedUser = Boolean(readStoredUser()?.tenantId);
    return hasToken && !hasCachedUser;
  });

  useEffect(() => {
    const token = localStorage.getItem('hf_token');
    if (!token) {
      setLoading(false);
      return;
    }
    const previousTenantId = readStoredUser()?.tenantId;
    authService
      .fetchMe()
      .then((data) => {
        if (data?.user) {
          if (previousTenantId && data.user.tenantId && previousTenantId !== data.user.tenantId) {
            clearAllTenantCaches();
          }
          localStorage.setItem('hf_user', JSON.stringify(data.user));
          setUser(data.user);
        }
      })
      .catch((err) => {
        const status = err.response?.status;
        if (status === 401 || status === 403) {
          localStorage.removeItem('hf_token');
          localStorage.removeItem('hf_user');
          localStorage.removeItem('hf_refresh_token');
          clearAllTenantCaches();
          setUser(null);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const { token, refreshToken, user: u } = await authService.login(email, password);
    clearAllTenantCaches();
    localStorage.removeItem('hf_impersonator');
    localStorage.setItem('hf_token', token);
    localStorage.setItem('hf_refresh_token', refreshToken);
    localStorage.setItem('hf_user', JSON.stringify(u));
    setUser(u);
    return u;
  }, []);

  const register = useCallback(async (payload) => {
    const { token, refreshToken, user: u } = await authService.register(payload);
    clearAllTenantCaches();
    localStorage.setItem('hf_token', token);
    localStorage.setItem('hf_refresh_token', refreshToken);
    localStorage.setItem('hf_user', JSON.stringify(u));
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(() => {
    const refreshToken = localStorage.getItem('hf_refresh_token');
    // Best-effort: revoke the refresh token server-side so it can't be
    // silently used again. Never blocks clearing the local session on it.
    if (refreshToken) authService.logout(refreshToken).catch(() => {});
    // Holds the admin's saved session - must not survive into the next login.
    localStorage.removeItem('hf_impersonator');
    localStorage.removeItem('hf_token');
    localStorage.removeItem('hf_user');
    localStorage.removeItem('hf_refresh_token');
    clearAllTenantCaches();
    setUser(null);
  }, []);

  const loginWithToken = useCallback(async (token, refreshToken) => {
    clearAllTenantCaches();
    localStorage.setItem('hf_token', token);
    if (refreshToken) localStorage.setItem('hf_refresh_token', refreshToken);
    try {
      const data = await authService.fetchMe();
      localStorage.setItem('hf_user', JSON.stringify(data.user));
      setUser(data.user);
      return data.user;
    } catch (err) {
      localStorage.removeItem('hf_token');
      localStorage.removeItem('hf_user');
      localStorage.removeItem('hf_refresh_token');
      clearAllTenantCaches();
      setUser(null);
      throw err;
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, loginWithToken, isAuthenticated: !!user }),
    [user, loading, login, register, logout, loginWithToken]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
