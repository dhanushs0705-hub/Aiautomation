"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  MessageSquarePlus,
  FolderArchive,
  Upload,
  FilePlus2,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  MessageSquare,
  Smartphone,
  Sparkles,
  Coins,
  Mic,
  ReceiptText,
  Boxes,
  BookOpen,
  TrendingUp,
  ClipboardList,
  LayoutDashboard,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { PLAN_TIERS } from "@/lib/constants";
import { WhatsAppSettingsModal } from "@/components/auth/WhatsAppSettingsModal";
import { PlanSelectionModal } from "@/components/auth/PlanSelectionModal";
import { LanguageSelect, useLanguage } from "@/components/layout/LanguageProvider";
import type { ChatSession, PlanTier, Profile } from "@/types/database";

interface SidebarProps {
  profile: Profile;
  recentChats: ChatSession[];
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({
  profile,
  recentChats,
  collapsed,
  onToggleCollapse,
}: SidebarProps) {
  const pathname = usePathname();
  const {t} = useLanguage();
  const router = useRouter();
  const [waOpen, setWaOpen] = useState(false);
  const isOwner = profile.role === "owner";
  const currentTier: PlanTier = (profile.plan_tier as PlanTier) || "lite";
  const [planOpen, setPlanOpen] = useState(false);

  const navItems = [
    { href: "/overview", label: t("home"), icon: LayoutDashboard },
    { href: "/upload", label: t("upload"), icon: Upload },
    { href: "/create-invoice", label: t("create"), icon: Mic },
    { href: "/created-invoices", label: t("invoices"), icon: ReceiptText },
    { href: "/estimates", label: t("estimate"), icon: ClipboardList },
    { href: "/ledger", label: t("ledger"), icon: BookOpen },
    { href: "/profit", label: t("profit"), icon: TrendingUp },
    { href: "/inventory", label: t("inventory"), icon: Boxes },
    { href: "/pdf-builder", label: t("pdf"), icon: FilePlus2 },
    { href: "/chat", label: t("chat"), icon: MessageSquarePlus },
    { href: "/vault", label: t("vault"), icon: FolderArchive },
  ];

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const initials = (profile.full_name || profile.username || profile.email || "U")
    .split(/[\s._-]+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <>
      <aside
        className={cn(
          "flex h-dvh max-h-dvh shrink-0 flex-col overflow-y-auto border-r border-[#E1E4E8] bg-[#F7F8FA] transition-all duration-200",
          collapsed ? "w-16" : "w-[min(256px,calc(100vw-3rem))]"
        )}
      >
        {/* Brand Header */}
        <div className="flex h-14 shrink-0 items-center justify-between px-3.5">
          {!collapsed && (
            <Link href="/upload" className="flex items-center gap-2.5 group">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#B54708] text-white shadow-xs transition-transform group-hover:scale-105">
                <img src="/icon.svg" width={28} height={28} alt="Negociu" className="block" />
              </div>
              <span className="font-display text-[15px] font-semibold tracking-tight text-[#19212D]">
                Negociu
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#596270] transition-colors hover:bg-[#EEF0F3] hover:text-[#19212D] cursor-pointer"
            title={collapsed ? t("expand") : t("collapse")} aria-label={collapsed ? t("expand") : t("collapse")}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Primary Action */}
        <div className="px-2.5 pb-2">
          <Link
            href="/chat"
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl border border-[#E1E4E8] bg-white px-3 py-2 text-xs font-medium text-[#19212D] shadow-2xs transition-all hover:border-[#B54708]/50 hover:bg-[#FFF1E7]/60",
              collapsed && "px-0"
            )}
          >
            <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-[#B54708]" />
            {!collapsed && <span>{t("chat")}</span>}
          </Link>
        </div>

        {/* Main Navigation */}
        <nav className="min-h-0 overflow-y-auto space-y-0.5 px-2.5 py-2" aria-label="Navigation">
          {navItems.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== "/chat" && pathname.startsWith(item.href + "/"));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  isActive
                    ? "bg-[#FFF1E7] text-[#19212D]"
                    : "text-[#495567] hover:bg-[#F1F3F6] hover:text-[#19212D]",
                  collapsed && "justify-center px-0"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    isActive ? "text-[#B54708]" : "text-[#687282]"
                  )}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}

          {/* Locked Owner Governance Badge (visible ONLY to role === 'owner') */}
          {profile.role === "owner" && (
            <Link
              href="/admin"
              title={collapsed ? t("owner") : undefined}
              className={cn(
                "mt-2 flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-[13px] font-medium transition-colors",
                pathname.startsWith("/admin")
                  ? "border-[#B54708]/40 bg-[#FFF1E7] text-[#993B08]"
                  : "border-[#E1E4E8] bg-white/70 text-[#19212D] hover:bg-[#FFF1E7]/60",
                collapsed && "justify-center px-0"
              )}
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#B54708]" />
              {!collapsed && (
                <span className="flex flex-1 items-center justify-between truncate">
                  <span>{t("owner")}</span>
                  <span className="rounded bg-[#19212D] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#FFFFFF]">
                    {t("ownerBadge")}
                  </span>
                </span>
              )}
            </Link>
          )}
        </nav>

        {/* Recent Chats */}
        {!collapsed && (
          <div className="mt-3 flex min-h-20 flex-1 flex-col border-t border-[#E1E4E8] px-2.5 pt-3">
            <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#596270]">
              {t("recent")}
            </p>
            <div className="flex-1 space-y-0.5 overflow-y-auto pr-1">
              {recentChats.length === 0 ? (
                <p className="px-2 py-2 text-[11px] text-[#687282]">
                  {t("recentEmpty")}
                </p>
              ) : (
                recentChats.map((chat) => {
                  const active = pathname === `/chat/${chat.id}`;
                  return (
                    <Link
                      key={chat.id}
                      href={`/chat/${chat.id}`}
                      className={cn(
                        "flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors",
                        active
                          ? "bg-[#FFF1E7] font-medium text-[#19212D]"
                          : "text-[#495567] hover:bg-[#F1F3F6] hover:text-[#19212D]"
                      )}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#687282]" />
                      <span className="truncate">{chat.title}</span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Footer: Plan & Credits (non-owners), WhatsApp Link & User Profile */}
        <div className="mt-auto shrink-0 border-t border-[#E1E4E8] p-2.5">
          {!collapsed && <LanguageSelect className="mb-2" />}
          {!collapsed && !isOwner && (
            <button
              type="button"
              onClick={() => setPlanOpen(true)}
              className="mb-2 flex w-full items-center justify-between rounded-xl border border-[#E1E4E8] bg-white px-2.5 py-2 text-left text-[11px] transition-colors hover:border-[#B54708]/50 hover:bg-[#FFF1E7]/40 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#19212D]">
                <Sparkles className="h-3.5 w-3.5 text-[#B54708]" />
                {PLAN_TIERS[currentTier]?.name || "Negociu Lite"}
              </span>
              <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-medium text-[#495567]">
                <Coins className="h-3 w-3 text-[#925419]" />
                {profile.credits_remaining ?? 50} left
              </span>
            </button>
          )}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setWaOpen(true)}
              className="mb-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#495567] transition-colors hover:bg-[#F1F3F6] hover:text-[#19212D] cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5 text-[#4C7050]" />
              <span className="truncate">
                {profile.whatsapp_number
                  ? `WA: ${profile.whatsapp_number}`
                  : t("linkWhatsApp")}
              </span>
            </button>
          )}

          <div
            className={cn(
              "flex items-center gap-2.5 rounded-xl bg-white/80 p-2 border border-[#E1E4E8]",
              collapsed && "justify-center p-1.5"
            )}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#19212D] text-[11px] font-semibold text-[#FFFFFF]">
              {initials || "U"}
            </div>
            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-[#19212D]">
                    {profile.full_name || profile.username}
                  </p>
                  <p className="truncate text-[10px] text-[#687282]">
                    @{profile.username}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-md p-1 text-[#687282] hover:bg-[#F7F8FA] hover:text-[#B54545] cursor-pointer"
                  title={t("signOut")} aria-label={t("signOut")}
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </aside>

      <WhatsAppSettingsModal
        open={waOpen}
        onOpenChange={setWaOpen}
        initialNumber={profile.whatsapp_number || ""}
        initialName={profile.full_name || ""}
      />
      {!isOwner && (
        <PlanSelectionModal
          open={planOpen}
          onOpenChange={setPlanOpen}
          currentTier={currentTier}
          isMandatoryFirstPick={profile.plan_selected === false}
        />
      )}
    </>
  );
}
