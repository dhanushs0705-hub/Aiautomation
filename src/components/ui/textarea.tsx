import * as React from "react";
import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[80px] w-full rounded-lg border border-[#E5E4DF] bg-white px-3 py-2 text-sm text-[#1A1915] placeholder:text-[#9A978F] transition-colors focus-visible:outline-none focus-visible:border-[#D97757] focus-visible:ring-2 focus-visible:ring-[#D97757]/15 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };
