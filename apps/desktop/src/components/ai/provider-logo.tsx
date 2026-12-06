"use client";

import { MONO_PROVIDERS as MONO, PROVIDER_NAMES, opticalSize, providerName } from "@/lib/mate-chat/providers";

// What a provider is called, which marks take an ink, and each mark's
// optical size are shared with the iPhone app (lib/mate-chat/providers);
// exported from here as before.
export { PROVIDER_NAMES, opticalSize, providerName };

// A provider's mark. Some marks ship as a single white or currentColor
// shape, and those are painted through a CSS mask so they take whatever
// ink the card wants; the multicolour ones are drawn as they are.

// "casuro" is Casuro Auto's own mark (public/casuro-fav.svg), drawn as it is.
const KNOWN = new Set([
  ...MONO,
  "google", "moonshotai", "z-ai", "meta", "mistralai", "deepseek", "inception",
  "stepfun", "inclusionai", "minimax", "upstage", "nvidia", "cohere", "tencent", "kt",
  "casuro",
]);

/** One accent per house, used sparingly: the provider line and the price. */
export const PROVIDER_ACCENT: Record<string, string> = {
  anthropic: "#C96442",
  openai: "#0F766E",
  google: "#1A73E8",
  "x-ai": "var(--color-casuro-dark)",
  moonshotai: "#027AFF",
  "z-ai": "#3859FF",
  qwen: "#7C3AED",
  meta: "#0081FB",
  mistralai: "#EA580C",
  deepseek: "#4D6BFE",
  inception: "#D97706",
};

export function providerAccent(provider: string): string {
  return PROVIDER_ACCENT[provider] ?? "color-mix(in srgb, var(--color-casuro-dark) 80%, transparent)";
}

export function ProviderLogo({
  provider,
  size = 48,
  ink = "var(--color-casuro-dark)",
  plain = false,
  className,
}: {
  provider: string;
  size?: number;
  /** Colour for the single-shape marks. */
  ink?: string;
  /**
   * Draw a single-shape mark as the picture it is, in its own dark ink,
   * with no CSS mask: for a mark on a ground that is always light. WebKit
   * (every browser on an iPhone) does not paint a masked element inside an
   * SVG foreignObject, which is where the charts put these marks.
   */
  plain?: boolean;
  className?: string;
}) {
  if (!KNOWN.has(provider)) {
    return (
      <span
        className={className}
        style={{
          width: size,
          height: size,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: size / 4,
          background: ink,
          color: "var(--color-casuro-dark-foreground)",
          fontSize: size * 0.32,
          fontWeight: 600,
          letterSpacing: "0.04em",
        }}
      >
        {providerName(provider).slice(0, 2).toUpperCase()}
      </span>
    );
  }
  const src = provider === "casuro" ? "casuro-fav.svg" : `providers/${provider}.svg`;
  if (MONO.has(provider) && !plain) {
    return (
      <span
        role="img"
        aria-label={providerName(provider)}
        className={className}
        style={{
          width: size,
          height: size,
          display: "inline-block",
          background: ink,
          WebkitMaskImage: `url(${src})`,
          maskImage: `url(${src})`,
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
          WebkitMaskSize: "contain",
          maskSize: "contain",
        }}
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={providerName(provider)} width={size} height={size} className={className} style={{ objectFit: "contain" }} />;
}
