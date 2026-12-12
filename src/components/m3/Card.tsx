"use client";

import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export type CardVariant = "outlined" | "elevated" | "filled";

type Props = HTMLAttributes<HTMLDivElement> & {
  variant?: CardVariant;
};

const VARIANT_CLASS: Record<CardVariant, string> = {
  outlined: "bg-card border border-line shadow-card",
  elevated: "bg-card border border-line shadow-card",
  filled: "bg-surface-container",
};

/**
 * M3 Card — 三種 variant 對應 components.md。
 * 預設 padding 20，圓角 md (16px)。
 */
export function Card({ variant = "outlined", className, ...rest }: Props) {
  return (
    <div
      className={cn("rounded-tile p-4 sm:p-5", VARIANT_CLASS[variant], className)}
      {...rest}
    />
  );
}
