"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, RefreshCw } from "lucide-react";
import { getHomeRouteForRole, useAuth } from "@/contexts/AuthContext";
import type { UserRole } from "@/types/auth";

interface RoleGuardProps {
  allowedRoles: readonly UserRole[];
  children: ReactNode;
}

export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const router = useRouter();
  const { status, profile, errorMessage } = useAuth();

  useEffect(() => {
    if (status === "unauthenticated" || status === "inactive") {
      router.replace("/login");
      return;
    }

    if (
      status === "authenticated" &&
      profile &&
      !allowedRoles.includes(profile.role)
    ) {
      router.replace(getHomeRouteForRole(profile.role));
    }
  }, [allowedRoles, profile, router, status]);

  if (status === "config_error") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-lg border border-border-subtle bg-surface p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-700">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-semibold text-text-primary">
            Entorno sin configurar
          </h1>
          <p className="mt-2 text-sm text-text-secondary">
            {errorMessage ?? "Faltan variables de conexión de Firebase."}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Reintentar
          </button>
        </div>
      </main>
    );
  }

  if (
    status !== "authenticated" ||
    !profile ||
    !allowedRoles.includes(profile.role)
  ) {
    return (
      <div
        className="flex min-h-screen bg-canvas"
        aria-busy="true"
        aria-label="Verificando sesión"
      >
        <div className="hidden w-[232px] shrink-0 bg-brand-primary/95 md:block" />
        <div className="flex-1 p-6 md:p-8">
          <div className="h-8 w-56 animate-pulse rounded bg-surface-muted" />
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <div className="h-28 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-28 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-28 animate-pulse rounded-lg bg-surface-muted" />
          </div>
          <div className="mt-6 h-64 animate-pulse rounded-lg bg-surface-muted" />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
