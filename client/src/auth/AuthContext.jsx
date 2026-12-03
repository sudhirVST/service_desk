import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { AuthApi } from '../api/resources.js';
import { apiFetch, setAccessToken } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | signed-in | signed-out
  const bootstrapped = useRef(false);

  useEffect(() => {
    // Refresh tokens are single-use/rotating, so this must run exactly once
    // per page load — StrictMode's dev-mode double-invoke would otherwise
    // race two /auth/refresh calls against the same cookie and the loser
    // (a 401) can clobber an otherwise-valid session.
    if (bootstrapped.current) return;
    bootstrapped.current = true;

    (async () => {
      try {
        const data = await apiFetch('/auth/refresh', { method: 'POST', retry: false });
        setAccessToken(data.accessToken);
        setUser(data.user);
        setStatus('signed-in');
      } catch {
        setStatus('signed-out');
      }
    })();
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await AuthApi.login(email, password);
    setAccessToken(data.accessToken);
    setUser(data.user);
    setStatus('signed-in');
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await AuthApi.logout();
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus('signed-out');
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, status, login, logout }}>{children}</AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
