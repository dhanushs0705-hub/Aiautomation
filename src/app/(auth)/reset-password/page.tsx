"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Lock, Loader2, ArrowLeft, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not update password.");
        return;
      }
      toast.success("Password updated. Sign in with your new password.");
      router.push(data.redirectTo || "/upload");
      router.refresh();
    } catch {
      toast.error("Network error while updating password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FFFFFF] px-4 py-12">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top,_rgba(217,119,87,0.08),_transparent_52%)]" />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md space-y-5 rounded-2xl border border-[#E1E4E8] bg-white p-8 shadow-[0_8px_32px_rgba(26,25,21,0.05)] animate-folio-in"
      >
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#F0D1C5] bg-[#FFF1E7] px-2.5 py-0.5 text-[11px] font-medium text-[#993B08]">
            <Lock className="h-3 w-3" />
            Password Recovery
          </div>
          <h1 className="pt-1 font-display text-2xl font-semibold tracking-tight text-[#19212D]">
            Set a new password
          </h1>
          <p className="text-xs leading-relaxed text-[#596270]">
            Choose a strong new password (at least 8 characters) for your Negociu
            username login.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="rp-password">New Password</Label>
          <Input
            id="rp-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Min. 8 characters"
            required
            autoComplete="new-password"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="rp-confirm">Confirm New Password</Label>
          <Input
            id="rp-confirm"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat new password"
            required
            autoComplete="new-password"
          />
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={saving}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          Update Password &amp; Continue
        </Button>

        <div className="text-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-1 text-xs text-[#596270] hover:text-[#19212D]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>
      </form>
    </main>
  );
}
