"use client";

import React, { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { ArtifactProvider } from "@/components/layout/ArtifactContext";
import { Sidebar } from "@/components/layout/Sidebar";
import { PdfArtifactDrawer } from "@/components/layout/PdfArtifactDrawer";
import type { ChatSession, Profile } from "@/types/database";

interface AppShellProps {
  profile: Profile;
  recentChats: ChatSession[];
  children: React.ReactNode;
}

export function AppShell({ profile, recentChats, children }: AppShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close mobile drawer on route navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <ArtifactProvider>
      <div className="flex h-screen w-full overflow-hidden bg-[#FAF9F5]">
        {/* Desktop Sidebar */}
        <div className="hidden md:flex">
          <Sidebar
            profile={profile}
            recentChats={recentChats}
            collapsed={collapsed}
            onToggleCollapse={() => setCollapsed((c) => !c)}
          />
        </div>

        {/* Mobile Slide-Over Sidebar */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-[#1A1915]/25 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
            />
            <div className="relative z-10 flex h-full">
              <Sidebar
                profile={profile}
                recentChats={recentChats}
                collapsed={false}
                onToggleCollapse={() => setMobileOpen(false)}
              />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="ml-2 mt-3 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#1A1915] shadow-md cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Mobile Top Header */}
          <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#E5E4DF] bg-[#F4F3EE] px-4 md:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#1A1915] hover:bg-[#E7E5DC] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-sm font-semibold text-[#1A1915]">
              Folio
            </span>
            <div className="w-9" />
          </header>

          <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            {children}
          </main>
        </div>

        <PdfArtifactDrawer />
      </div>
    </ArtifactProvider>
  );
}
