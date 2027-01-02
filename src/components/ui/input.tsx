import * as React from "react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-lg border border-[#E1E4E8] bg-white px-3 py-1.5 text-sm text-[#19212D] placeholder:text-[#9A978F] transition-colors focus-visible:outline-none focus-visible:border-[#B54708] focus-visible:ring-2 focus-visible:ring-[#B54708]/15 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
