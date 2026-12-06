// shadcn/ui's Skeleton: a soft pulsing block in the muted colour, holding a shape until its content arrives.
import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" className={cn("animate-pulse rounded-md bg-casuro-muted", className)} {...props} />;
}

/** An image that waits on a skeleton and fades in once loaded, so nothing flashes. */
export function FadeImage({ src, className, onFail, ...props }: React.ComponentProps<"img"> & { onFail?: () => void }) {
  return <img src={src} {...props} onLoad={(e) => { e.currentTarget.style.opacity = "1"; }} onError={() => onFail?.()}
    style={{ opacity: 0, transition: "opacity 300ms cubic-bezier(0.23, 1, 0.32, 1)" }} className={className} />;
}
