"use client";

/**
 * @author: @kokonutui
 * @description: AI Loading State
 * @version: 2.0.0
 * @date: 2026-10-14
 * @license: MIT
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 *
 * Casuro's copy, cut down to the one step a thread shows at a time: an
 * agent thinking. Kept from Kokonut: the spinner that becomes a check that
 * draws itself, the wave through the running step's letters, the step's
 * time, and the latest lines scrolling up under it while it runs. Changed:
 * one step rather than a list with a header; once done the step opens onto
 * the whole of what was thought (`children`) instead of folding a list; the
 * lines are prose, so they are not numbered or set in mono; there is no
 * demo run; and it wears the brand tokens at the size of the text around
 * it.
 */

import { ChevronRight } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "@/lib/utils";

export type AgentStepStatus = "running" | "done";

interface AILoadingStepProps {
  /** What the step is called now, e.g. "Thinking", then "Thought for 4.2s". */
  label: string;
  status: AgentStepStatus;
  /** The step's lines so far. While it runs the latest ones show under it. */
  lines?: string[];
  /** Everything the step produced, shown when a finished step is opened. */
  children?: ReactNode;
  className?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const LINE_HEIGHT = 20;
const VISIBLE_LINES = 3;

function StepIcon({ status }: { status: AgentStepStatus }) {
  return (
    <span className="relative flex size-4 shrink-0 items-center justify-center">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          animate={{ opacity: 1, filter: "blur(0px)" }}
          className="absolute inset-0 flex items-center justify-center"
          exit={{ opacity: 0, filter: "blur(2px)" }}
          initial={{ opacity: 0, filter: "blur(2px)" }}
          key={status}
          transition={{ duration: 0.18, ease: EASE_OUT }}
        >
          {status === "running" && (
            <svg
              aria-hidden="true"
              className="size-3.5 motion-safe:animate-spin"
              fill="none"
              style={{ animationDuration: "0.8s" }}
              viewBox="0 0 16 16"
            >
              <circle className="stroke-casuro-dark/15" cx="8" cy="8" r="6.25" strokeWidth="1.5" />
              <path
                className="stroke-casuro-green"
                d="M8 1.75a6.25 6.25 0 0 1 6.25 6.25"
                strokeLinecap="round"
                strokeWidth="1.5"
              />
            </svg>
          )}
          {status === "done" && (
            <svg aria-hidden="true" className="size-3.5 text-casuro-green" fill="none" viewBox="0 0 16 16">
              {/* The check draws itself once, from the short stroke out. */}
              <motion.path
                animate={{ pathLength: 1 }}
                d="M3.5 8.5 6.5 11.5 12.5 4.5"
                initial={{ pathLength: 0 }}
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                transition={{ duration: 0.3, ease: EASE_OUT, delay: 0.05 }}
              />
            </svg>
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** The running step's latest lines, scrolling up as new ones arrive. */
function StepLog({ lines }: { lines: string[] }) {
  const offset = Math.max(0, lines.length - VISIBLE_LINES);
  const fade = lines.length > VISIBLE_LINES - 1 ? "linear-gradient(to bottom, rgb(0 0 0 / 0.25), black 70%)" : undefined;
  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden text-xs"
      style={{
        height: LINE_HEIGHT * Math.min(lines.length, VISIBLE_LINES),
        maskImage: fade,
        WebkitMaskImage: fade,
        transition: "height 240ms cubic-bezier(0.23, 1, 0.32, 1)",
      }}
    >
      <div
        className="transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
        style={{ transform: `translateY(${-offset * LINE_HEIGHT}px)` }}
      >
        {lines.map((line, index) => (
          <motion.div
            animate={{ opacity: 1 }}
            className="truncate text-casuro-dark/50"
            initial={{ opacity: 0 }}
            // A line is named by where it sits: one still being written
            // keeps its place and only its text grows.
            key={index}
            style={{ height: LINE_HEIGHT, lineHeight: `${LINE_HEIGHT}px` }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
          >
            {line}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

// Same stylesheet as AI Text Loading, so the two share one copy on a page.
const WAVE_CSS = `
@keyframes kokonut-ai-wave { 50% { opacity: 0.3; } }
.kokonut-ai-wave { animation: kokonut-ai-wave 1.6s ease-in-out infinite both; }
@media (prefers-reduced-motion: reduce) { .kokonut-ai-wave { animation: none; } }
`;

/** A soft brightness wave through the running step's letters. */
function WaveText({ text }: { text: string }) {
  return (
    <>
      <style href="kokonut-ai-wave" precedence="default">
        {WAVE_CSS}
      </style>
      {Array.from(text).map((char, i) => (
        <span
          className="kokonut-ai-wave whitespace-pre"
          // Letters of one fixed label, never reordered.
          key={i}
          style={{ animationDelay: `${i * 0.05}s` }}
        >
          {char}
        </span>
      ))}
    </>
  );
}

export const formatStepTime = (ms: number) => (ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`);

export default function AILoadingStep({ label, status, lines = [], children, className }: AILoadingStepProps) {
  const contentId = useId();
  const running = status === "running";
  const [open, setOpen] = useState(false);
  // A step that is still running shows its latest lines itself; there is
  // nothing more to open until it is done.
  const canOpen = !running && Boolean(children);
  const shown = canOpen && open;

  return (
    <MotionConfig reducedMotion="user">
      <div className={cn("w-full", className)} data-state={status}>
        <button
          aria-controls={contentId}
          aria-expanded={shown}
          className={cn(
            "group flex h-6 items-center gap-2 rounded-md text-xs outline-hidden focus-visible:ring-2 focus-visible:ring-casuro-dark/15",
            canOpen && "cursor-pointer"
          )}
          disabled={!canOpen}
          onClick={() => setOpen((o) => !o)}
          type="button"
        >
          <StepIcon status={status} />
          <span
            className={cn(
              "font-medium transition-colors duration-200",
              running ? "text-casuro-dark" : "text-casuro-dark/60 group-hover:text-casuro-dark"
            )}
          >
            {running ? (
              <>
                <span className="sr-only">{label}</span>
                <span aria-hidden="true">
                  <WaveText text={label} />
                </span>
              </>
            ) : (
              label
            )}
          </span>
          {canOpen && (
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3 text-casuro-dark/40 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                shown && "rotate-90"
              )}
            />
          )}
        </button>

        {running && lines.length > 0 && (
          <div className="ml-[7.5px] border-casuro-dark/10 border-l pl-3.5">
            <StepLog lines={lines} />
          </div>
        )}

        <AnimatePresence initial={false}>
          {shown && (
            <motion.div
              animate={{ height: "auto", opacity: 1 }}
              className="overflow-hidden"
              exit={{ height: 0, opacity: 0 }}
              id={contentId}
              initial={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
            >
              <div className="ml-[7.5px] border-casuro-dark/10 border-l py-0.5 pl-3.5 text-casuro-dark/60 text-xs leading-relaxed">
                {children}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
