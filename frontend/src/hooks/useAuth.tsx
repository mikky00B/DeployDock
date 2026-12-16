import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { getCurrentUser, login, logout, register, type AuthResponse, type LoginPayload, type RegisterPayload } from "../api/auth";
import { setUnauthorizedHandler } from "../api/client";
import type { User } from "../types/auth";

const TOKEN_STORAGE_KEY = "deploydock.access_token";

type AuthContextValue = {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  authError: string | null;
  signIn: (payload: LoginPayload) => Promise<AuthResponse>;
  signUp: (payload: RegisterPayload) => Promise<AuthResponse>;
  completeAuth: (response: AuthResponse) => void;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(token));
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;

    async function loadUser(savedToken: string) {
      setIsLoading(true);
      try {
        const currentUser = await getCurrentUser(savedToken);
        if (isActive) {
          setUser(currentUser);
          setAuthError(null);
        }
      } catch {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        if (isActive) {
          setToken(null);
          setUser(null);
        }
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    }

    if (!token) {
      setIsLoading(false);
      return () => {
        isActive = false;
      };
    }

    // storeSession already set user for this token (login / verify). Skip /me
    // so a transient failure cannot wipe a brand-new session or flash the splash.
    if (user) {
      setIsLoading(false);
      return () => {
        isActive = false;
      };
    }

    void loadUser(token);

    return () => {
      isActive = false;
    };
  }, [token, user]);

  const storeSession = useCallback((nextToken: string, nextUser: User) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
    setToken(nextToken);
    setUser(nextUser);
    setAuthError(null);
  }, []);

  // An authenticated request answered 401 means the token expired or was
  // revoked: clear the session and let the route guard send the user to
  // login, instead of leaving every page showing API errors forever.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      setToken(null);
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const signIn = useCallback(
    async (payload: LoginPayload) => {
      try {
        const response = await login(payload);
        // Verification-required responses carry no token; the caller shows
        // the code form and finishes via completeAuth.
        if (response.email_verification_required) {
          setAuthError(null);
          return response;
        }
        storeSession(response.token.access_token, response.user);
        return response;
      } catch (error) {
        setAuthError(error instanceof Error ? error.message : "Could not sign in");
        throw error;
      }
    },
    [storeSession],
  );

  const signUp = useCallback(
    async (payload: RegisterPayload) => {
      try {
        const response = await register(payload);
        if (response.email_verification_required) {
          setAuthError(null);
          return response;
        }
        storeSession(response.token.access_token, response.user);
        return response;
      } catch (error) {
        setAuthError(error instanceof Error ? error.message : "Could not create account");
        throw error;
      }
    },
    [storeSession],
  );

  const completeAuth = useCallback(
    (response: AuthResponse) => {
      storeSession(response.token.access_token, response.user);
    },
    [storeSession],
  );

  const signOut = useCallback(async () => {
    await logout(token).catch(() => undefined);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setAuthError(null);
  }, [token]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo(
    () => ({
      user,
      token,
      isLoading,
      authError,
      signIn,
      signUp,
      completeAuth,
      signOut,
      clearAuthError,
    }),
    [authError, clearAuthError, completeAuth, isLoading, signIn, signOut, signUp, token, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}
