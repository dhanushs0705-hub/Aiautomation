import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B54708]/40 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[#B54708] text-white shadow-xs hover:bg-[#933708] active:scale-[0.99]",
        dark: "bg-[#19212D] text-[#FFFFFF] shadow-xs hover:bg-[#293342]",
        outline:
          "border border-[#E1E4E8] bg-white text-[#19212D] hover:bg-[#F7F8FA] hover:border-[#C9CED6]",
        ghost: "text-[#495567] hover:bg-[#F1F3F6] hover:text-[#19212D]",
        subtle:
          "bg-[#F7F8FA] text-[#19212D] hover:bg-[#F1F3F6] border border-transparent",
        destructive:
          "bg-[#B54545] text-white hover:bg-[#9E3A3A]",
        link: "text-[#B54708] underline-offset-4 hover:underline",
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
