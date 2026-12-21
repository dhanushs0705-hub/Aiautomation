"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Sparkles,
  Zap,
  Crown,
  Check,
  HardDrive,
  Coins,
  Loader2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PLAN_TIERS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { PlanTier } from "@/types/database";

interface PlanSelectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentTier?: PlanTier;
  isMandatoryFirstPick?: boolean;
}

const TIER_ICONS: Record<PlanTier, React.ReactNode> = {
  lite: <Zap className="h-4 w-4 text-[#5B7C99]" />,
  pro: <Sparkles className="h-4 w-4 text-[#D97757]" />,
  max: <Crown className="h-4 w-4 text-[#B8864E]" />,
};

export function PlanSelectionModal({
  open,
  onOpenChange,
  currentTier = "lite",
  isMandatoryFirstPick = false,
}: PlanSelectionModalProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<PlanTier>(currentTier);
  const [saving, setSaving] = useState(false);

  async function handleConfirm(tier: PlanTier) {
    setSelected(tier);
    setSaving(true);
    try {
      const res = await fetch("/api/profile/plan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_tier: tier }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not activate plan.");
        return;
      }
      toast.success(
        `${PLAN_TIERS[tier].name} activated (${PLAN_TIERS[tier].storageLabel} storage · ${PLAN_TIERS[tier].creditsLimit} AI credits)`
      );
      onOpenChange(false);
      router.refresh();
    } catch {
      toast.error("Network error while updating plan.");
    } finally {
      setSaving(false);
    }
  }

  const orderedPlans: PlanTier[] = ["lite", "pro", "max"];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-4xl p-6 sm:p-7">
        <DialogHeader className="space-y-1.5 text-center sm:text-left">
          <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#F0D1C5] bg-[#FBF0EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#B85738]">
            <Sparkles className="h-3 w-3" />
            Choose Your Folio Workspace Plan
          </div>
          <DialogTitle className="font-display text-2xl font-semibold text-[#1A1915]">
            {isMandatoryFirstPick
              ? "Pick a plan to unlock your invoice workspace"
              : "Upgrade or switch your Folio plan"}
          </DialogTitle>
          <DialogDescription>
            Every tier includes encrypted PDF archival, AI Vision extraction,
            and natural-language invoice search with tailored storage &amp; AI
            credit allowances.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-3">
          {orderedPlans.map((tierKey) => {
            const plan = PLAN_TIERS[tierKey];
            const isActive = selected === tierKey;
            const isPro = tierKey === "pro";

            return (
              <div
                key={tierKey}
                onClick={() => setSelected(tierKey)}
                className={cn(
                  "relative flex cursor-pointer flex-col justify-between rounded-2xl border p-5 transition-all",
                  isActive
                    ? "border-[#D97757] bg-[#FBF0EC]/35 shadow-sm ring-2 ring-[#D97757]/15"
                    : isPro
                      ? "border-[#E5E4DF] bg-white hover:border-[#D97757]/60"
                      : "border-[#E5E4DF] bg-[#FAF9F5]/60 hover:border-[#D4D2C9] hover:bg-white"
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E4DF] bg-white">
                        {TIER_ICONS[tierKey]}
                      </div>
                      <h3 className="font-display text-base font-semibold text-[#1A1915]">
                        {plan.name}
                      </h3>
                    </div>
                    {plan.badge && (
                      <Badge variant={isPro ? "default" : "neutral"}>
                        {plan.badge}
                      </Badge>
                    )}
                  </div>

                  <p className="mt-2 text-xs text-[#6B6961]">{plan.tagline}</p>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="font-display text-2xl font-bold text-[#1A1915]">
                      {plan.priceLabel}
                    </span>
                  </div>

                  {/* Storage & Credits Pill Summary */}
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[#E5E4DF] bg-white p-2.5 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-[#5B7C99]" />
                      <div>
                        <p className="text-[10px] text-[#7A776E]">Storage</p>
                        <p className="font-mono-num font-semibold text-[#1A1915]">
                          {plan.storageLabel}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Coins className="h-3.5 w-3.5 text-[#D97757]" />
                      <div>
                        <p className="text-[10px] text-[#7A776E]">AI Credits</p>
                        <p className="font-mono-num font-semibold text-[#1A1915]">
                          {plan.creditsLimit.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>

                  <ul className="mt-4 space-y-2">
                    {plan.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2 text-xs text-[#43413B]"
                      >
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4C7050]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  type="button"
                  variant={isPro || isActive ? "default" : "outline"}
                  className="mt-5 w-full"
                  disabled={saving}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleConfirm(tierKey);
                  }}
                >
                  {saving && selected === tierKey ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  {currentTier === tierKey && !isMandatoryFirstPick
                    ? `Current (${plan.name})`
                    : `Select ${plan.name}`}
                </Button>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
