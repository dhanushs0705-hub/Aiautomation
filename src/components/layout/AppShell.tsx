"use client";

import React, { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { LayoutDashboard, ReceiptText, Boxes, Menu, X } from "lucide-react";
import { ArtifactProvider } from "@/components/layout/ArtifactContext";
import { Sidebar } from "@/components/layout/Sidebar";
import { PdfArtifactDrawer } from "@/components/layout/PdfArtifactDrawer";
import { useLanguage, LanguageSelect } from "@/components/layout/LanguageProvider";
import type { ChatSession, Profile } from "@/types/database";

interface AppShellProps {
  profile: Profile;
  recentChats: ChatSession[];
  children: React.ReactNode;
}

export function AppShell({ profile, recentChats, children }: AppShellProps) {
  const pathname = usePathname();
  const {t} = useLanguage();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("negociu-sidebar-collapsed") === "true"); } catch { /* storage unavailable */ }
  }, []);
  function toggleSidebar() {
    setCollapsed(previous => { const next = !previous; try {localStorage.setItem("negociu-sidebar-collapsed",String(next));} catch {} return next; });
  }
  useEffect(() => {
    if (!mobileOpen) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileOpen(false); };
    document.addEventListener("keydown",close);
    return () => document.removeEventListener("keydown",close);
  }, [mobileOpen]);

  // Close mobile drawer on route navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <ArtifactProvider>
      <div className="flex h-dvh w-full overflow-hidden bg-[#FFFFFF]">
        {/* Desktop Sidebar */}
        <div className="hidden md:flex">
          <Sidebar
            profile={profile}
            recentChats={recentChats}
            collapsed={collapsed}
            onToggleCollapse={toggleSidebar}
          />
        </div>

        {/* Mobile Slide-Over Sidebar */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-label={t("more")} aria-modal="true">
            <div
              className="fixed inset-0 bg-[#19212D]/25 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
            />
            <div className="relative z-10 flex h-full max-w-[calc(100vw-3rem)]">
              <Sidebar
                profile={profile}
                recentChats={recentChats}
                collapsed={false}
                onToggleCollapse={() => setMobileOpen(false)}
              />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="ml-2 mt-3 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#19212D] shadow-md cursor-pointer"
                aria-label={t("collapse")}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Mobile Top Header */}
          <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#E1E4E8] bg-[#F7F8FA] px-4 md:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#19212D] hover:bg-[#EEF0F3] cursor-pointer"
              aria-label={t("expand")} aria-expanded={mobileOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-sm font-semibold text-[#19212D]">
              Negociu
            </span>
            <LanguageSelect />
          </header>

          <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            {children}
          </main>
          <nav aria-label={t("more")} className="grid grid-cols-4 shrink-0 border-t border-border bg-white px-1 pb-[env(safe-area-inset-bottom)] md:hidden">
            {[{href:"/overview",name:t("home"),Icon:LayoutDashboard},{href:"/create-invoice",name:t("create"),Icon:ReceiptText},{href:"/inventory",name:t("inventory"),Icon:Boxes}].map(({href,name,Icon}) => <Link key={href} href={href} aria-current={pathname===href ? "page":undefined} className={`flex min-h-14 flex-col justify-center items-center gap-1 text-[11px] ${pathname===href ? "text-accent font-semibold":"text-muted"}`}><Icon size={18}/><span className="text-center">{name}</span></Link>)}
            <button type="button" className="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] text-muted" onClick={() => setMobileOpen(true)}><Menu size={18}/>{t("more")}</button>
          </nav>
        </div>

        <PdfArtifactDrawer />
      </div>
    </ArtifactProvider>
  );
}
