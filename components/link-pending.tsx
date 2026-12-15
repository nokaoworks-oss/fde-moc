"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

export function LinkPending({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <Loader2
      aria-hidden
      className={`size-3.5 shrink-0 animate-spin transition-opacity duration-150 ${
        pending ? "opacity-100" : "opacity-0"
      } ${className}`}
    />
  );
}
