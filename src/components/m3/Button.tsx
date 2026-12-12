"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type ButtonVariant = "filled" | "tonal" | "outlined" | "text";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  startIcon?: ReactNode;
  endIcon?: ReactNode;
};

const BASE =
  "inline-flex items-center justify-center gap-2 h-10 rounded-badge font-sans text-body-md font-bold " +
  "transition-colors duration-m3-short ease-m3-standard " +
  "outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink " +
  "disabled:cursor-not-allowed disabled:opacity-40";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  filled:
    "btn-pop bg-accent text-accent-on hover:bg-accent-hover px-6",
  tonal:
    "btn-pop-dark bg-ink text-card hover:bg-ink/90 px-5",
  outlined:
    "btn-pop bg-card text-ink hover:bg-neutral-soft active:bg-line px-5",
  text: "bg-transparent text-primary hover:bg-primary/5 active:bg-primary/10 px-3",
};

export function Button({
  variant = "filled",
  className,
  startIcon,
  endIcon,
  children,
  ...rest
}: Props) {
  return (
    <button
      type="button"
      className={cn(BASE, VARIANT_CLASS[variant], className)}
      {...rest}
    >
      {startIcon}
      {children}
      {endIcon}
    </button>
  );
}
