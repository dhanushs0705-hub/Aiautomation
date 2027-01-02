"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ShieldOff, LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export default function AccountSuspendedPage() {
  const router = useRouter();

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FFFFFF] px-4 py-12">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-[#E8CECE] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F9EFEF] text-[#B54545]">
          <ShieldOff className="h-6 w-6" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-xl font-semibold text-[#19212D]">
            Access Temporarily Suspended
          </h1>
          <p className="text-xs leading-relaxed text-[#596270]">
            Your Folio account access has been paused by the workspace owner.
            Your archived invoices remain safely stored in PostgreSQL &amp;
            encrypted storage. Please reach out to your administrator to restore
            access.
          </p>
        </div>
        <Button variant="outline" onClick={handleSignOut} className="w-full">
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </div>
    </main>
  );
}
