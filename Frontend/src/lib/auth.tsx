"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError, SIGNED_OUT_EVENT } from "./api";

export type Role = "Student" | "Instructor" | "SuperAdmin" | "LabStaff";

export type User = {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  phoneNumber: string | null;
  emailVerified: boolean;
  emailNotifications: boolean;
  authProviders: string[];
};

type AuthState = {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  signOut: () => Promise<void>;
  setUser: (u: User | null) => void;
  has: (...roles: Role[]) => boolean;
};

declare global {
  interface Window {
    __eds_me?: Promise<{ success?: boolean; data?: { user: User } } | null>;
  }
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    // The page may already have asked (see lib/earlyStart.ts). Use that answer if it is good, otherwise ask the normal way.
    const early = window.__eds_me;
    window.__eds_me = undefined;
    const load = async () => {
      const j = early ? await early : null;
      if (j?.success && j.data?.user) return j.data;
      return api.get<{ user: User }>("/auth/me");
    };
    load()
      .then((d) => alive && setUser(d.user))
      .catch(() => alive && setUser(null))
      .finally(() => alive && setLoading(false));
    const out = () => setUser(null);
    window.addEventListener(SIGNED_OUT_EVENT, out);
    return () => {
      alive = false;
      window.removeEventListener(SIGNED_OUT_EVENT, out);
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const d = await api.post<{ user: User }>("/auth/login", { email, password });
    setUser(d.user);
    return d.user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
    }
    setUser(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, loading, signIn, signOut, setUser, has: (...roles) => roles.some((r) => user?.roles.includes(r)) }),
    [user, loading, signIn, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
