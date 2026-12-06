// A side panel that opens and folds the way the Casuro builder's does (builder-chat-aside.tsx):
// its width eases while what is inside keeps its full width, so the edge reveals the panel
// instead of squeezing it. Folded, it stays mounted, so a round in progress carries on.

import { motion, useReducedMotion } from "motion/react";
import { useRef, type ReactNode } from "react";

export function SideSlide({ open, width, children }: { open: boolean; width: number; children: ReactNode }) {
  const reduce = useReducedMotion();
  // Only opening and folding ease; a drag of the edge follows the pointer exactly.
  const last = useRef(open);
  const toggled = last.current !== open;
  last.current = open;
  return (
    <motion.div
      aria-hidden={!open}
      inert={!open}
      initial={false}
      animate={{ width: open ? width : 0, opacity: open ? 1 : 0 }}
      transition={toggled && !reduce ? { width: { duration: 0.26, ease: [0.23, 1, 0.32, 1] }, opacity: { duration: 0.18 } } : { duration: 0 }}
      className="h-full shrink-0 overflow-hidden"
    >
      <div className="h-full" style={{ width }}>{children}</div>
    </motion.div>
  );
}
