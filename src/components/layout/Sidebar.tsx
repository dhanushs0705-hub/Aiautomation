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
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { PLAN_TIERS } from "@/lib/constants";
import { WhatsAppSettingsModal } from "@/components/auth/WhatsAppSettingsModal";
import { PlanSelectionModal } from "@/components/auth/PlanSelectionModal";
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
  const router = useRouter();
  const [waOpen, setWaOpen] = useState(false);
  const isOwner = profile.role === "owner";
  const currentTier: PlanTier = (profile.plan_tier as PlanTier) || "lite";
  const [planOpen, setPlanOpen] = useState(
    !isOwner && profile.plan_selected === false
  );

  const navItems = [
    { href: "/upload", label: "Upload & Ingest", icon: Upload },
    { href: "/create-invoice", label: "Create Invoice", icon: Mic },
    { href: "/created-invoices", label: "Created Invoices", icon: ReceiptText },
    { href: "/estimates", label: "Estimation Bill", icon: ClipboardList },
    { href: "/ledger", label: "Ledger", icon: BookOpen },
    { href: "/profit", label: "Profit & Investment", icon: TrendingUp },
    { href: "/inventory", label: "Inventory", icon: Boxes },
    { href: "/pdf-builder", label: "PDF Builder", icon: FilePlus2 },
    { href: "/chat", label: "AI Invoice Finder", icon: MessageSquarePlus },
    { href: "/vault", label: "Invoice Vault", icon: FolderArchive },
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
          "flex h-screen shrink-0 flex-col border-r border-[#E5E4DF] bg-[#F4F3EE] transition-all duration-200",
          collapsed ? "w-16" : "w-64"
        )}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between px-3.5">
          {!collapsed && (
            <Link href="/upload" className="flex items-center gap-2.5 group">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D97757] text-white shadow-xs transition-transform group-hover:scale-105">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6" />
                  <path d="M8 13h8" />
                  <path d="M8 17h5" />
                </svg>
              </div>
              <span className="font-display text-[15px] font-semibold tracking-tight text-[#1A1915]">
                Folio
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B6961] transition-colors hover:bg-[#E7E5DC] hover:text-[#1A1915] cursor-pointer"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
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
              "flex items-center justify-center gap-2 rounded-xl border border-[#E5E4DF] bg-white px-3 py-2 text-xs font-medium text-[#1A1915] shadow-2xs transition-all hover:border-[#D97757]/50 hover:bg-[#FBF0EC]/60",
              collapsed && "px-0"
            )}
          >
            <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-[#D97757]" />
            {!collapsed && <span>New Invoice Query</span>}
          </Link>
        </div>

        {/* Main Navigation */}
        <nav className="space-y-0.5 px-2.5 py-2">
          {navItems.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== "/chat" && pathname.startsWith(item.href + "/"));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  isActive
                    ? "bg-[#E9E6DC] text-[#1A1915]"
                    : "text-[#57544D] hover:bg-[#ECEAE1] hover:text-[#1A1915]",
                  collapsed && "justify-center px-0"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    isActive ? "text-[#D97757]" : "text-[#7A776E]"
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
              title={collapsed ? "Owner Portal" : undefined}
              className={cn(
                "mt-2 flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-[13px] font-medium transition-colors",
                pathname.startsWith("/admin")
                  ? "border-[#D97757]/40 bg-[#FBF0EC] text-[#B85738]"
                  : "border-[#E0DED6] bg-white/70 text-[#1A1915] hover:bg-[#FBF0EC]/60",
                collapsed && "justify-center px-0"
              )}
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#D97757]" />
              {!collapsed && (
                <span className="flex flex-1 items-center justify-between truncate">
                  <span>Owner Portal</span>
                  <span className="rounded bg-[#1A1915] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#FAF9F5]">
                    Owner
                  </span>
                </span>
              )}
            </Link>
          )}
        </nav>

        {/* Recent Chats */}
        {!collapsed && (
          <div className="mt-3 flex min-h-0 flex-1 flex-col border-t border-[#E5E4DF] px-2.5 pt-3">
            <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8C8A83]">
              Recent Chats
            </p>
            <div className="flex-1 space-y-0.5 overflow-y-auto pr-1">
              {recentChats.length === 0 ? (
                <p className="px-2 py-2 text-[11px] text-[#96938A]">
                  Ask Folio about your invoices by date or category.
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
                          ? "bg-[#E9E6DC] font-medium text-[#1A1915]"
                          : "text-[#57544D] hover:bg-[#ECEAE1] hover:text-[#1A1915]"
                      )}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#96938A]" />
                      <span className="truncate">{chat.title}</span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Footer: Plan & Credits (non-owners), WhatsApp Link & User Profile */}
        <div className="mt-auto border-t border-[#E5E4DF] p-2.5">
          {!collapsed && !isOwner && (
            <button
              type="button"
              onClick={() => setPlanOpen(true)}
              className="mb-2 flex w-full items-center justify-between rounded-xl border border-[#E5E4DF] bg-white px-2.5 py-2 text-left text-[11px] transition-colors hover:border-[#D97757]/50 hover:bg-[#FBF0EC]/40 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1A1915]">
                <Sparkles className="h-3.5 w-3.5 text-[#D97757]" />
                {PLAN_TIERS[currentTier]?.name || "Folio Lite"}
              </span>
              <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-medium text-[#57544D]">
                <Coins className="h-3 w-3 text-[#B8864E]" />
                {profile.credits_remaining ?? 50} left
              </span>
            </button>
          )}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setWaOpen(true)}
              className="mb-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#57544D] transition-colors hover:bg-[#ECEAE1] hover:text-[#1A1915] cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5 text-[#4C7050]" />
              <span className="truncate">
                {profile.whatsapp_number
                  ? `WA: ${profile.whatsapp_number}`
                  : "Link WhatsApp Number"}
              </span>
            </button>
          )}

          <div
            className={cn(
              "flex items-center gap-2.5 rounded-xl bg-white/80 p-2 border border-[#E5E4DF]",
              collapsed && "justify-center p-1.5"
            )}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1A1915] text-[11px] font-semibold text-[#FAF9F5]">
              {initials || "U"}
            </div>
            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-[#1A1915]">
                    {profile.full_name || profile.username}
                  </p>
                  <p className="truncate text-[10px] text-[#7A776E]">
                    @{profile.username}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-md p-1 text-[#7A776E] hover:bg-[#F4F3EE] hover:text-[#B54545] cursor-pointer"
                  title="Sign out"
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
