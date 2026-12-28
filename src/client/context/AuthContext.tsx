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
import {
  clearCachedAuthSession,
  getCachedAuthSession,
  setCachedAuthSession,
} from '../lib/posOfflineDb';
import { isNetworkError } from '../lib/posSyncEngine';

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
        void clearCachedAuthSession();
        return;
      }

      try {
        const me = await apiFetch<AuthMeResponse>('/api/auth/me');
        setUser(me.user);
        setStore(me.store);
        void setCachedAuthSession(me.user, me.store);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          setStore(null);
          void clearCachedAuthSession();
        } else if (isNetworkError(err)) {
          const cached = await getCachedAuthSession();
          if (cached) {
            setInitialized(true);
            setUser(cached.user);
            setStore(cached.store);
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
    } catch (err) {
      if (isNetworkError(err)) {
        const cached = await getCachedAuthSession();
        if (cached) {
          setInitialized(true);
          setUser(cached.user);
          setStore(cached.store);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      void clearCachedAuthSession();
    });
    void refresh();
    return () => setUnauthorizedHandler(null);
  }, [refresh]);

  const setSession = useCallback((nextUser: AuthUser, nextStore: StoreSettings) => {
    setInitialized(true);
    setUser(nextUser);
    setStore(nextStore);
    void setCachedAuthSession(nextUser, nextStore);
  }, []);

  const updateStore = useCallback(
    (nextStore: StoreSettings) => {
      setStore(nextStore);
      setUser((prevUser) => {
        if (prevUser) {
          void setCachedAuthSession(prevUser, nextStore);
        }
        return prevUser;
      });
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout and clear local state anyway
    }
    setUser(null);
    void clearCachedAuthSession();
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
