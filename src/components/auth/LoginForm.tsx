"use client";

import React, { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Loader2, ArrowRight, ShieldCheck, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const errorParam = searchParams.get("error");
  const nextPath = searchParams.get("next") || "/upload";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingLogin, setLoadingLogin] = useState(false);

  async function handleGoogleSignIn() {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      toast.error(
        "Supabase is not configured yet. Copy .env.example to .env.local and add your Supabase credentials, then restart npm run dev."
      );
      return;
    }
    setLoadingGoogle(true);
    try {
      const supabase = createClient();
      const origin = window.location.origin;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });
      if (error) {
        toast.error(error.message);
        setLoadingGoogle(false);
      }
    } catch {
      toast.error("Unable to start Google sign-in.");
      setLoadingGoogle(false);
    }
  }

  async function handleUsernameLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      toast.error("Enter both your username and password.");
      return;
    }

    setLoadingLogin(true);
    try {
      const res = await fetch("/api/auth/username-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.code === "ACCOUNT_SUSPENDED") {
          router.push("/account-suspended");
          return;
        }
        toast.error(data.error || "Invalid username or password.");
        return;
      }

      router.push(data.redirectTo || nextPath);
      router.refresh();
    } catch {
      toast.error("Network error while signing in.");
    } finally {
      setLoadingLogin(false);
    }
  }

  return (
    <div className="w-full max-w-md space-y-6 rounded-2xl border border-[#E5E4DF] bg-white p-8 shadow-[0_8px_32px_rgba(26,25,21,0.05)] animate-folio-in">
      {/* Brand mark */}
      <div className="space-y-2 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#D97757] text-white shadow-sm">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
            <path d="M8 13h8" />
            <path d="M8 17h5" />
          </svg>
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1A1915]">
          Sign in to Folio
        </h1>
        <p className="text-xs leading-relaxed text-[#6B6961]">
          Your minimalist AI workspace for summarizing, PDF-archiving, and
          searching WhatsApp &amp; uploaded invoices.
        </p>
      </div>

      {errorParam && (
        <div className="flex items-start gap-2 rounded-xl border border-[#E8CECE] bg-[#F9EFEF] px-3.5 py-2.5 text-xs text-[#9A4949]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{errorParam}</span>
        </div>
      )}

      {/* Primary: Mandatory Google OAuth for first-time registration */}
      <div className="space-y-2">
        <Button
          type="button"
          variant="dark"
          size="lg"
          className="w-full"
          onClick={handleGoogleSignIn}
          disabled={loadingGoogle}
        >
          {loadingGoogle ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 24 24">
              <path
                fill="#EA4335"
                d="M12 5.04c1.64 0 3.12.56 4.28 1.67l3.2-3.2C17.54 1.68 14.97.6 12 .6 7.36.6 3.37 3.26 1.44 7.15l3.73 2.89C6.07 7.21 8.79 5.04 12 5.04z"
              />
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.73 2.9c2.18-2.01 3.69-4.97 3.69-8.72z"
              />
              <path
                fill="#FBBC05"
                d="M5.17 14.96A7.15 7.15 0 0 1 4.78 12c0-.68.12-1.35.39-1.96L1.44 7.15A11.39 11.39 0 0 0 .6 12c0 1.82.43 3.55 1.19 5.08l3.38-2.12z"
              />
              <path
                fill="#34A853"
                d="M12 23.4c3.24 0 5.95-1.07 7.93-2.91l-3.73-2.9c-1.07.72-2.45 1.16-4.2 1.16-3.21 0-5.93-2.17-6.83-5.08l-3.38 2.12C3.7 20.53 7.56 23.4 12 23.4z"
              />
            </svg>
          )}
          Continue with Google
        </Button>
        <p className="flex items-center justify-center gap-1 text-[11px] text-[#7A776E]">
          <ShieldCheck className="h-3 w-3 text-[#4C7050]" />
          New users must verify via Gmail OAuth first
        </p>
      </div>

      <div className="relative flex items-center py-1">
        <Separator className="flex-1" />
        <span className="px-3 text-[11px] uppercase tracking-wider text-[#96938A]">
          Returning user
        </span>
        <Separator className="flex-1" />
      </div>

      {/* Returning Users: Username + Password */}
      <form onSubmit={handleUsernameLogin} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="login-username">Username</Label>
          <Input
            id="login-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. alex.patel"
            autoComplete="username"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="login-password">Password</Label>
          <Input
            id="login-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your linked password"
            autoComplete="current-password"
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          size="lg"
          className="w-full"
          disabled={loadingLogin}
        >
          {loadingLogin ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowRight className="h-4 w-4 text-[#D97757]" />
          )}
          Sign in with Username &amp; Password
        </Button>
      </form>
    </div>
  );
}
