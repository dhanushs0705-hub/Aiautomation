"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowRight,
  Lock,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface OnboardingFormProps {
  email: string;
  defaultFullName: string;
}

export function OnboardingForm({ email, defaultFullName }: OnboardingFormProps) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState(defaultFullName);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [availability, setAvailability] = useState<
    "idle" | "checking" | "available" | "taken" | "invalid"
  >("idle");
  const [availReason, setAvailReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (!clean) {
      setAvailability("idle");
      setAvailReason("");
      return;
    }
    if (!/^[a-z0-9_.-]{3,30}$/.test(clean)) {
      setAvailability("invalid");
      setAvailReason("3–30 chars: lowercase letters, numbers, ., _ or -");
      return;
    }

    setAvailability("checking");
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`
        );
        const data = await res.json();
        if (data.available) {
          setAvailability("available");
          setAvailReason("Username is available");
        } else {
          setAvailability("taken");
          setAvailReason(data.reason || "Already taken");
        }
      } catch {
        setAvailability("idle");
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [username]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (availability !== "available") {
      toast.error("Please pick a valid, available username.");
      return;
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          password,
          confirmPassword,
          fullName: fullName.trim() || undefined,
          whatsappNumber: whatsappNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not finish onboarding.");
        return;
      }
      toast.success("Account linked! Welcome to Folio.");
      router.push(data.redirectTo || "/upload");
      router.refresh();
    } catch {
      toast.error("Network error while completing setup.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-md space-y-5 rounded-2xl border border-[#E5E4DF] bg-white p-8 shadow-[0_8px_32px_rgba(26,25,21,0.05)] animate-folio-in"
    >
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#CEE0CF] bg-[#EFF5EF] px-2.5 py-0.5 text-[11px] font-medium text-[#3F6343]">
          <UserCheck className="h-3 w-3" />
          Verified via Google: {email}
        </div>
        <h1 className="pt-1 font-display text-2xl font-semibold tracking-tight text-[#1A1915]">
          Complete your workspace setup
        </h1>
        <p className="text-xs leading-relaxed text-[#6B6961]">
          Choose a unique username and password to link direct login credentials
          to your verified Google identity.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ob-name">Full Name</Label>
        <Input
          id="ob-name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Alex Patel"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ob-username">Unique Username *</Label>
        <div className="relative">
          <Input
            id="ob-username"
            value={username}
            onChange={(e) => setUsername(e.target.value.toLowerCase())}
            placeholder="alex.patel"
            required
            className="pr-9 font-mono-num"
          />
          <div className="absolute right-2.5 top-2.5">
            {availability === "checking" && (
              <Loader2 className="h-4 w-4 animate-spin text-[#96938A]" />
            )}
            {availability === "available" && (
              <CheckCircle2 className="h-4 w-4 text-[#4C7050]" />
            )}
            {(availability === "taken" || availability === "invalid") && (
              <XCircle className="h-4 w-4 text-[#B54545]" />
            )}
          </div>
        </div>
        {availReason && (
          <p
            className={`text-[11px] ${
              availability === "available"
                ? "text-[#4C7050]"
                : "text-[#B54545]"
            }`}
          >
            {availReason}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ob-password">Password *</Label>
          <Input
            id="ob-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Min. 8 characters"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ob-confirm">Confirm Password *</Label>
          <Input
            id="ob-confirm"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ob-wa">
          WhatsApp Number <span className="text-[#96938A]">(optional)</span>
        </Label>
        <Input
          id="ob-wa"
          value={whatsappNumber}
          onChange={(e) => setWhatsappNumber(e.target.value)}
          placeholder="+919876543210"
          className="font-mono-num"
        />
        <p className="text-[11px] text-[#7A776E]">
          Lets you forward receipts directly from WhatsApp into your vault.
        </p>
      </div>

      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={submitting || availability !== "available"}
      >
        {submitting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Lock className="h-4 w-4" />
        )}
        Link Credentials &amp; Enter Folio
        <ArrowRight className="h-4 w-4" />
      </Button>
    </form>
  );
}
