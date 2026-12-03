"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { getHomeRouteForRole, useAuth } from "@/contexts/AuthContext";
import { loginSchema } from "@/lib/validators/auth";

export default function LoginPage() {
  const router = useRouter();
  const { status, profile, errorMessage, signIn, clearError } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === "authenticated" && profile) {
      router.replace(getHomeRouteForRole(profile.role));
    }
  }, [profile, router, status]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    clearError();

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFormError(
        parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const signedProfile = await signIn(
        parsed.data.email,
        parsed.data.password,
      );
      router.replace(getHomeRouteForRole(signedProfile.role));
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "No fue posible iniciar sesión.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const visibleError = formError ?? errorMessage;

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-[400px] overflow-hidden rounded-xl border border-border-subtle bg-surface">
        <div className="flex items-center justify-center bg-brand-primary px-8 py-7">
          <Image
            src="/brand/logo-nombre.png"
            alt="Montemar Parfums"
            width={220}
            height={72}
            priority
            className="h-auto max-h-14 w-auto object-contain"
          />
        </div>

        <div className="px-6 py-7 sm:px-8">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary">
            Acceso interno
          </h1>

          {visibleError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{visibleError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-text-primary"
              >
                Correo electrónico
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                disabled={submitting || status === "config_error"}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@montemarparfums.com"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-brand-primary focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-text-primary"
              >
                Contraseña
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  disabled={submitting || status === "config_error"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface pl-3.5 pr-11 text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-brand-primary focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                  }
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-text-secondary hover:text-text-primary"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={
                submitting ||
                status === "loading" ||
                status === "config_error"
              }
              className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Iniciar sesión
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
