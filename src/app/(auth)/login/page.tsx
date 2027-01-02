import React, { Suspense } from "react";
import { LoginIntro } from "@/components/auth/LoginIntro";
import { LoginForm } from "@/components/auth/LoginForm";

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_1fr] items-center bg-[#FFFFFF] px-4 py-8 lg:px-16">
      <LoginIntro />
      <div className="flex justify-center">
      <Suspense fallback={<div className="text-xs text-[#596270]">Loading...</div>}>
        <LoginForm />
      </Suspense>
      </div>
    </main>
  );
}
