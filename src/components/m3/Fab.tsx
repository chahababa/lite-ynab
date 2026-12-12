"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

type FabSize = "sm" | "md" | "lg";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  size?: FabSize;
  /** Extended FAB：圓角 lg 而非完全圓，含文字 + icon。 */
  extended?: boolean;
  icon?: ReactNode;
};

const SIZE_CLASS: Record<FabSize, string> = {
  sm: "h-10 w-10",
  md: "h-14 w-14",
  lg: "h-24 w-24",
};

export function Fab({
  size = "md",
  extended = false,
  icon,
  className,
  children,
  ...rest
}: Props) {
  return (
    <button
      type="button"
      className={cn(
        "btn-pop inline-flex items-center justify-center bg-accent text-accent-on",
        "hover:bg-accent-hover",
        "outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink",
        "disabled:cursor-not-allowed disabled:opacity-40",
        extended
          ? "h-14 px-5 gap-2 rounded-inner text-body-md font-bold"
          : cn(SIZE_CLASS[size], "rounded-inner"),
        className,
      )}
      {...rest}
    >
      {icon}
      {extended ? children : null}
    </button>
  );
}
