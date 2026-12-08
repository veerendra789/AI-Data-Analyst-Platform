import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import api from "../services/api";
import { RecoverySessionError, WorkspaceProfileError } from "../services/supabaseAuthErrors";
import { supabase, takePendingRecovery } from "../lib/supabase";
import { isRecoveryPath } from "../lib/recoveryPath";
import type { User } from "../types/auth";
import { AuthContext } from "./authContextValue";

type ProfileRequest = { token: string; promise: Promise<void>; failed: boolean };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const activeProfileToken = useRef<string | null>(null);
  const profileRequest = useRef<ProfileRequest | null>(null);
  const recoverySession = useRef<Session | null>(null);
  const [recoveryReady, setRecoveryReady] = useState(false);

  const clearRecovery = useCallback(() => {
    recoverySession.current = null;
    setRecoveryReady(false);
  }, []);

  const clearProfile = useCallback(() => {
    activeProfileToken.current = null;
    profileRequest.current = null;
    setUser(null);
    setIsLoading(false);
    setProfileUnavailable(false);
  }, []);

  const loadProfile = useCallback(({ access_token: token }: Session) => {
    if (activeProfileToken.current !== token) return Promise.reject(new WorkspaceProfileError());
    const current = profileRequest.current;
    if (current?.token === token) return current.promise;

    setUser(null);
    setIsLoading(true);
    setProfileUnavailable(false);
    // Bind the request to this session without consulting Supabase from its auth callback.
    const request: ProfileRequest = {
      token,
      failed: false,
      promise: api.get<User>("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      }).then(({ data }) => {
        if (profileRequest.current !== request) throw new WorkspaceProfileError();
        setUser(data);
      }).catch(() => {
        request.failed = true;
        if (profileRequest.current === request) setProfileUnavailable(true);
        throw new WorkspaceProfileError();
      }).finally(() => {
        if (profileRequest.current === request) setIsLoading(false);
      }),
    };
    profileRequest.current = request;
    return request.promise;
  }, []);

  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    const startRecovery = (session: Session) => {
      recoverySession.current = session;
      setRecoveryReady(true);
      clearProfile();
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === "PASSWORD_RECOVERY" && session && isRecoveryPath()) {
          takePendingRecovery();
          startRecovery(session);
          return;
        }
        const recovery = recoverySession.current;
        if (recovery && session?.user.id === recovery.user.id
          && ["INITIAL_SESSION", "TOKEN_REFRESHED", "USER_UPDATED", "SIGNED_IN"].includes(event)) {
          if (event !== "SIGNED_IN" || session.access_token === recovery.access_token) {
            recoverySession.current = session;
            return;
          }
        }
        if (recovery) clearRecovery();
        if (session && !isRecoveryPath()) {
          activeProfileToken.current = session.access_token;
          void loadProfile(session).catch(() => undefined);
        } else clearProfile();
      },
    );
    const pendingRecovery = takePendingRecovery();
    if (pendingRecovery && isRecoveryPath()) startRecovery(pendingRecovery);

    return () => {
      subscription.unsubscribe();
      activeProfileToken.current = null;
      profileRequest.current = null;
    };
  }, [clearProfile, clearRecovery, loadProfile]);

  const login = async (email: string, password: string) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    clearRecovery();
    if (profileRequest.current?.failed) profileRequest.current = null;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data.session) throw new Error("Supabase did not return a session.");
    await loadProfile(data.session);
  };

  const retryProfile = async () => {
    if (!supabase || recoverySession.current) throw new WorkspaceProfileError();
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session || session.access_token !== activeProfileToken.current) throw new WorkspaceProfileError();
    if (profileRequest.current?.failed) profileRequest.current = null;
    await loadProfile(session);
  };

  const resetPassword = async (password: string) => {
    const recovery = recoverySession.current;
    if (!supabase || !recovery) throw new RecoverySessionError();
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session || session.access_token !== recoverySession.current?.access_token) {
      clearRecovery();
      throw new RecoverySessionError();
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    clearRecovery();
    clearProfile();
  };

  const register = async (name: string, email: string, password: string): Promise<boolean> => {
    if (!supabase) throw new Error("Supabase is not configured.");
    if (profileRequest.current?.failed) profileRequest.current = null;
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: name.trim() } },
    });
    if (error) throw error;
    if (!data.session) return false;
    await loadProfile(data.session);
    return true;
  };

  const logout = async () => {
    clearRecovery();
    clearProfile();
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, profileUnavailable, login, retryProfile, recoveryReady, resetPassword, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

