"use client";

import { cn } from "@/lib/utils";

interface ShimmerTextProps {
  children: React.ReactNode;
  className?: string;
  animationSpeed?: number;
}

export function ShimmerText({
  children,
  className,
  animationSpeed = 2,
}: ShimmerTextProps) {
  return (
    <span
      className={cn(
        "relative inline-block bg-gradient-to-r from-casuro-dark via-casuro-dark/70 to-casuro-dark bg-clip-text text-transparent animate-shimmer",
        className
      )}
      style={{
        backgroundSize: "200% 100%",
        animationDuration: `${animationSpeed}s`,
      }}
    >
      {children}
      <style>{`
        @keyframes shimmer {
          0% {
            background-position: -200% 0;
          }
          100% {
            background-position: 200% 0;
          }
        }

        .animate-shimmer {
          animation: shimmer var(--animation-duration, 2s) ease-in-out infinite;
          /* The theme's own ink, so it reads on a dark ground as it does
             on a light one, with a paler band of it passing through. */
          background: linear-gradient(
            90deg,
            var(--color-casuro-dark) 25%,
            color-mix(in srgb, var(--color-casuro-dark) 45%, transparent) 50%,
            var(--color-casuro-dark) 75%
          );
          background-size: 200% 100%;
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
        }
      `}</style>
    </span>
  );
}