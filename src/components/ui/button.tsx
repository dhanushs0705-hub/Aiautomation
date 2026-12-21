import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97757]/40 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[#D97757] text-white shadow-xs hover:bg-[#C56647] active:scale-[0.99]",
        dark: "bg-[#1A1915] text-[#FAF9F5] shadow-xs hover:bg-[#2F2D27]",
        outline:
          "border border-[#E5E4DF] bg-white text-[#1A1915] hover:bg-[#F4F3EE] hover:border-[#D4D2C9]",
        ghost: "text-[#57544D] hover:bg-[#EFECE5] hover:text-[#1A1915]",
        subtle:
          "bg-[#F4F3EE] text-[#1A1915] hover:bg-[#EAE8E1] border border-transparent",
        destructive:
          "bg-[#B54545] text-white hover:bg-[#9E3A3A]",
        link: "text-[#D97757] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-11 rounded-xl px-5 text-sm",
        icon: "h-9 w-9",
        "icon-sm": "h-7 w-7 rounded-md",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
