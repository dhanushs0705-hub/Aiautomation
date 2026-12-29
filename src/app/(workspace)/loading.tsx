import React from "react";

export default function WorkspaceLoading() {
  return (
    <div className="min-h-screen bg-[#FAF9F5] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl animate-pulse space-y-6">
        <div className="h-8 w-56 rounded-lg bg-[#EAE7DF]" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-[#E5E4DF] bg-white"
            />
          ))}
        </div>
        <div className="h-80 rounded-xl border border-[#E5E4DF] bg-white" />
      </div>
    </div>
  );
}
