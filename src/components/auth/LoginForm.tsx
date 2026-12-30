"use client";

import React, { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Loader2, ArrowRight, ShieldCheck, AlertCircle, KeyRound, MailCheck, Phone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const errorParam = searchParams.get("error");
  const nextPath = searchParams.get("next") || "/upload";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingLogin, setLoadingLogin] = useState(false);

  // Phone OTP login (first-time & returning)
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [loadingPhone, setLoadingPhone] = useState(false);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);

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

  function normalizeE164(raw: string): string {
    const cleaned = raw.replace(/[\s()-]/g, "");
    if (cleaned.startsWith("+")) return cleaned;
    if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
    return `+${cleaned}`;
  }

  async function handleSendPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    const formatted = normalizeE164(phoneInput.trim());
    if (!/^\+\d{10,15}$/.test(formatted)) {
      toast.error("Enter a valid phone number (e.g. 9876543210 or +919876543210).");
      return;
    }
    setLoadingPhone(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOtp({ phone: formatted });
      if (error) {
        toast.error(error.message);
        return;
      }
      setPhoneInput(formatted);
      setOtpSent(true);
      toast.success(`OTP sent to ${formatted}`);
    } catch {
      toast.error("Unable to send OTP right now.");
    } finally {
      setLoadingPhone(false);
    }
  }

  async function handleVerifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!otpCode.trim()) {
      toast.error("Enter the 6-digit OTP.");
      return;
    }
    setLoadingPhone(true);
    try {
      const supabase = createClient();
      const formatted = normalizeE164(phoneInput.trim());
      const { data, error } = await supabase.auth.verifyOtp({
        phone: formatted,
        token: otpCode.trim(),
        type: "sms",
      });
      if (error || !data.user) {
        toast.error(error?.message || "Invalid OTP.");
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("is_allowed, onboarding_completed, username")
        .eq("id", data.user.id)
        .maybeSingle();

      if (profile && profile.is_allowed === false) {
        router.push("/account-suspended");
        return;
      }

      if (!profile || !profile.onboarding_completed || !profile.username) {
        router.push("/onboarding");
      } else {
        router.push(nextPath);
      }
      router.refresh();
    } catch {
      toast.error("Network error while verifying OTP.");
    } finally {
      setLoadingPhone(false);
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

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!forgotIdentifier.trim()) {
      toast.error("Enter your username or Gmail address.");
      return;
    }
    setSendingReset(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Unable to send reset link.");
        return;
      }
      setResetSent(true);
      toast.success("Password reset email sent if the account exists.");
    } catch {
      toast.error("Network error while requesting password reset.");
    } finally {
      setSendingReset(false);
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

        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => setPhoneOpen((v) => !v)}
        >
          <Phone className="h-4 w-4 text-[#D97757]" />
          Continue with Phone Number
        </Button>

        {phoneOpen && (
          <form
            onSubmit={otpSent ? handleVerifyPhoneOtp : handleSendPhoneOtp}
            className="space-y-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F5] p-3.5"
          >
            <div className="space-y-1">
              <Label htmlFor="login-phone" className="text-xs">
                Phone Number (SMS OTP)
              </Label>
              <Input
                id="login-phone"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="e.g. 9876543210 or +919876543210"
                disabled={otpSent}
              />
            </div>

            {otpSent && (
              <div className="space-y-1">
                <Label htmlFor="login-otp" className="text-xs">
                  Enter 6-digit OTP
                </Label>
                <Input
                  id="login-otp"
                  inputMode="numeric"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                />
              </div>
            )}

            <div className="flex gap-2">
              <Button
                type="submit"
                variant="dark"
                size="sm"
                className="flex-1"
                disabled={loadingPhone}
              >
                {loadingPhone ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : otpSent ? (
                  "Verify OTP & Continue"
                ) : (
                  "Send OTP"
                )}
              </Button>
              {otpSent && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode("");
                  }}
                >
                  Change
                </Button>
              )}
            </div>
          </form>
        )}

        <p className="flex items-center justify-center gap-1 text-[11px] text-[#7A776E]">
          <ShieldCheck className="h-3 w-3 text-[#4C7050]" />
          New users verify via Google or Phone OTP first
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
          <div className="flex items-center justify-between">
            <Label htmlFor="login-password">Password</Label>
            <button
              type="button"
              onClick={() => {
                setForgotIdentifier(username);
                setResetSent(false);
                setForgotOpen(true);
              }}
              className="text-[11px] font-medium text-[#D97757] hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          </div>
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

      {/* Forgot Password Dialog */}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#D97757]" />
              Reset your Folio password
            </DialogTitle>
            <DialogDescription>
              Enter your username or linked Gmail address. We&apos;ll send a
              password reset link to your verified Gmail, or you can always
              click <strong>Continue with Google</strong> directly.
            </DialogDescription>
          </DialogHeader>

          {resetSent ? (
            <div className="space-y-4 py-2">
              <div className="flex items-start gap-2.5 rounded-xl border border-[#CEE0CF] bg-[#EFF5EF] p-3.5 text-xs text-[#3F6343]">
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  If an active account matches{" "}
                  <strong>{forgotIdentifier}</strong>, a password reset link
                  has been sent to its linked Gmail inbox.
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setForgotOpen(false)}
              >
                Back to Sign In
              </Button>
            </div>
          ) : (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="forgot-identifier">Username or Gmail</Label>
                <Input
                  id="forgot-identifier"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  placeholder="alex.patel or alex@gmail.com"
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForgotOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={sendingReset}>
                  {sendingReset && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Send Reset Link
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
