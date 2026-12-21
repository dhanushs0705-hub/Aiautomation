import React, { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F5] px-4 py-12">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top,_rgba(217,119,87,0.08),_transparent_52%)]" />
      <Suspense fallback={<div className="text-xs text-[#6B6961]">Loading...</div>}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
