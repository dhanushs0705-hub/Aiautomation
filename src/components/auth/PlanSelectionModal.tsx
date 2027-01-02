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
  pro: <Sparkles className="h-4 w-4 text-[#B54708]" />,
  max: <Crown className="h-4 w-4 text-[#925419]" />,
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
    if (tier !== "lite") return;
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
      <DialogContent className="max-w-4xl max-h-[90dvh] overflow-y-auto p-5 sm:p-7">
        <DialogHeader className="space-y-1.5 text-center sm:text-left">
          <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#F0D1C5] bg-[#FFF1E7] px-2.5 py-0.5 text-[11px] font-semibold text-[#993B08]">
            <Sparkles className="h-3 w-3" />
            Workspace access
          </div>
          <DialogTitle className="font-display text-2xl font-semibold text-[#19212D]">
            {isMandatoryFirstPick
              ? "Start with the free workspace"
              : "Workspace plan"}
          </DialogTitle>
          <DialogDescription>
            Free access is available. Paid plans are informational only until billing is integrated; an administrator must approve changes.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-3">
          {orderedPlans.map((tierKey) => {
            const plan = PLAN_TIERS[tierKey];
            const isActive = selected === tierKey;
            const selectable = tierKey === "lite" && currentTier === "lite";
            const isPro = tierKey === "pro";

            return (
              <div
                key={tierKey}
                onClick={() => {if (selectable) setSelected(tierKey);}}
                className={cn(
                  "relative flex cursor-pointer flex-col justify-between rounded-2xl border p-5 transition-all",
                  isActive
                    ? "border-[#B54708] bg-[#FFF1E7]/35 shadow-sm ring-2 ring-[#B54708]/15"
                    : isPro
                      ? "border-[#E1E4E8] bg-white hover:border-[#B54708]/60"
                      : "border-[#E1E4E8] bg-[#FFFFFF]/60 hover:border-[#C9CED6] hover:bg-white"
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E1E4E8] bg-white">
                        {TIER_ICONS[tierKey]}
                      </div>
                      <h3 className="font-display text-base font-semibold text-[#19212D]">
                        {plan.name}
                      </h3>
                    </div>
                    {plan.badge && (
                      <Badge variant={isPro ? "default" : "neutral"}>
                        {plan.badge}
                      </Badge>
                    )}
                  </div>

                  <p className="mt-2 text-xs text-[#596270]">{plan.tagline}</p>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="font-display text-2xl font-bold text-[#19212D]">
                      {plan.priceLabel}
                    </span>
                  </div>

                  {/* Storage & Credits Pill Summary */}
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[#E1E4E8] bg-white p-2.5 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-[#5B7C99]" />
                      <div>
                        <p className="text-[10px] text-[#687282]">Storage</p>
                        <p className="font-mono-num font-semibold text-[#19212D]">
                          {plan.storageLabel}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Coins className="h-3.5 w-3.5 text-[#B54708]" />
                      <div>
                        <p className="text-[10px] text-[#687282]">AI Credits</p>
                        <p className="font-mono-num font-semibold text-[#19212D]">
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
                  disabled={saving || !selectable}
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
                    : selectable ? `Select ${plan.name}` : "Contact administrator"}
                </Button>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
