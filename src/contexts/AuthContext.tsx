"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from "firebase/auth";
import { doc, getDoc, Timestamp, type Firestore } from "firebase/firestore";
import { EnvConfigurationError } from "@/lib/env";
import { getFirebaseAuth, getFirestoreDb } from "@/lib/firebase/client";
import { mapAuthErrorToMessage } from "@/lib/auth/auth-errors";
import { purgeClientCaches } from "@/lib/auth/cache-purge";
import { loginSchema, userProfileDocSchema } from "@/lib/validators/auth";
import type { AuthStatus, UserProfile, UserRole } from "@/types/auth";

export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  profile: UserProfile | null;
  errorMessage: string | null;
  signIn: (email: string, password: string) => Promise<UserProfile>;
  signOut: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function getHomeRouteForRole(role: UserRole): string {
  return role === "admin" ? "/admin" : "/pdv";
}

function normalizeTimestamp(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  return null;
}

async function fetchActiveProfile(
  db: Firestore,
  uid: string,
): Promise<UserProfile | null> {
  const snapshot = await getDoc(doc(db, "users", uid));
  if (!snapshot.exists()) {
    return null;
  }

  const raw = snapshot.data();
  const parsed = userProfileDocSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.active) {
    return null;
  }

  return {
    uid,
    email: parsed.data.email,
    displayName: parsed.data.displayName,
    role: parsed.data.role,
    branchId: parsed.data.branchId,
    active: parsed.data.active,
    createdAt: normalizeTimestamp(raw?.createdAt),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const authRef = useRef<Auth | null>(null);
  const dbRef = useRef<Firestore | null>(null);
  const hadSessionRef = useRef(false);

  const forceCleanLogout = useCallback(
    async (
      auth: Auth | null,
      nextStatus: "unauthenticated" | "inactive",
      reason: string | null,
    ) => {
      if (auth?.currentUser) {
        try {
          await firebaseSignOut(auth);
        } catch {
          // Continúa con purga local aunque falle la revocación remota
        }
      }
      await purgeClientCaches();
      hadSessionRef.current = false;
      setUser(null);
      setProfile(null);
      setErrorMessage(reason);
      setStatus(nextStatus);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    let auth: Auth;
    let db: Firestore;

    try {
      auth = getFirebaseAuth();
      db = getFirestoreDb();
      authRef.current = auth;
      dbRef.current = db;
    } catch (error) {
      const msg =
        error instanceof EnvConfigurationError
          ? "Configuración de Firebase incompleta en este entorno."
          : "No fue posible inicializar el servicio de autenticación.";
      queueMicrotask(() => {
        if (!active) return;
        setErrorMessage(msg);
        setStatus("config_error");
      });
      return () => {
        active = false;
      };
    }

    const unsubscribe = onIdTokenChanged(auth, async (firebaseUser) => {
      if (!active) return;

      if (!firebaseUser) {
        if (hadSessionRef.current) {
          await purgeClientCaches();
          hadSessionRef.current = false;
        }
        if (!active) return;
        setUser(null);
        setProfile(null);
        setStatus((prev) => (prev === "inactive" ? "inactive" : "unauthenticated"));
        return;
      }

      try {
        const loadedProfile = await fetchActiveProfile(db, firebaseUser.uid);
        if (!active) return;

        if (!loadedProfile) {
          await forceCleanLogout(
            auth,
            "inactive",
            "Tu cuenta está inactiva o no tiene un perfil autorizado.",
          );
          return;
        }

        hadSessionRef.current = true;
        setUser(firebaseUser);
        setProfile(loadedProfile);
        setErrorMessage(null);
        setStatus("authenticated");
      } catch {
        if (!active) return;
        await forceCleanLogout(
          auth,
          "inactive",
          "Tu cuenta no está activa o fue revocada.",
        );
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [forceCleanLogout]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<UserProfile> => {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        const firstIssue =
          parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.";
        throw new Error(firstIssue);
      }

      const auth = authRef.current ?? getFirebaseAuth();
      const db = dbRef.current ?? getFirestoreDb();
      authRef.current = auth;
      dbRef.current = db;

      setErrorMessage(null);

      try {
        const credential = await signInWithEmailAndPassword(
          auth,
          parsed.data.email,
          parsed.data.password,
        );

        let loadedProfile: UserProfile | null = null;
        try {
          loadedProfile = await fetchActiveProfile(db, credential.user.uid);
        } catch {
          loadedProfile = null;
        }

        if (!loadedProfile) {
          const message =
            "Tu cuenta está inactiva o no tiene permisos asignados.";
          await forceCleanLogout(auth, "inactive", message);
          throw new Error(message);
        }

        hadSessionRef.current = true;
        setUser(credential.user);
        setProfile(loadedProfile);
        setStatus("authenticated");
        return loadedProfile;
      } catch (error) {
        const message = mapAuthErrorToMessage(error);
        setErrorMessage(message);
        throw new Error(message);
      }
    },
    [forceCleanLogout],
  );

  const signOut = useCallback(async () => {
    await forceCleanLogout(authRef.current, "unauthenticated", null);
  }, [forceCleanLogout]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      errorMessage,
      signIn,
      signOut,
      clearError,
    }),
    [status, user, profile, errorMessage, signIn, signOut, clearError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth debe utilizarse dentro de AuthProvider.");
  }
  return ctx;
}
