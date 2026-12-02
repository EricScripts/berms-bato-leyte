import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../api/client';
import type { AuthUser, BootstrapData } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  bootstrap: BootstrapData | null;
  refreshBootstrap: () => Promise<void>;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  setUserSession: (user: AuthUser, token: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);

  const refreshBootstrap = useCallback(async () => {
    const data = await apiRequest<BootstrapData>('/api/public/bootstrap');
    setBootstrap(data);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
      setStoredToken(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await refreshBootstrap();
        if (getStoredToken()) {
          await refreshUser();
        } else {
          // Also check HttpOnly cookie session
          try {
            const data = await apiRequest<{ user: AuthUser }>('/api/auth/me');
            setUser(data.user);
          } catch {
            setUser(null);
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshBootstrap, refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ user: AuthUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
  };

  const setUserSession = (u: AuthUser, token: string) => {
    setStoredToken(token);
    setUser(u);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        bootstrap,
        refreshBootstrap,
        refreshUser,
        login,
        logout,
        setUserSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
