import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type {
  AuthMeResponse,
  AuthStatusResponse,
  AuthUser,
  StoreSettings,
} from '../../shared/types';
import { ApiError, apiFetch, setUnauthorizedHandler } from '../lib/api';

interface AuthContextValue {
  loading: boolean;
  initialized: boolean;
  user: AuthUser | null;
  store: StoreSettings | null;
  refresh: () => Promise<void>;
  setSession: (user: AuthUser, store: StoreSettings) => void;
  updateStore: (store: StoreSettings) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [store, setStore] = useState<StoreSettings | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const status = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setInitialized(status.initialized);
      if (!status.initialized) {
        setUser(null);
        setStore(null);
        return;
      }

      try {
        const me = await apiFetch<AuthMeResponse>('/api/auth/me');
        setUser(me.user);
        setStore(me.store);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          setStore(null);
        } else {
          throw err;
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });
    void refresh();
    return () => setUnauthorizedHandler(null);
  }, [refresh]);

  const setSession = useCallback((nextUser: AuthUser, nextStore: StoreSettings) => {
    setInitialized(true);
    setUser(nextUser);
    setStore(nextStore);
  }, []);

  const updateStore = useCallback((nextStore: StoreSettings) => {
    setStore(nextStore);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout and clear local state anyway
    }
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ loading, initialized, user, store, refresh, setSession, updateStore, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
