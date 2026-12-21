import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-[#F0D1C5] bg-[#FBF0EC] text-[#B85738]",
        neutral: "border-[#E5E4DF] bg-[#F4F3EE] text-[#57544D]",
        success: "border-[#CEE0CF] bg-[#EFF5EF] text-[#3F6343]",
        danger: "border-[#E8CECE] bg-[#F9EFEF] text-[#9A4949]",
        dark: "border-[#1A1915] bg-[#1A1915] text-[#FAF9F5]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
