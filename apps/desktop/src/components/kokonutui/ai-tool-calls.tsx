"use client";

/**
 * @author: @kokonutui
 * @description: AI Tool Calls
 * @version: 1.1.0
 * @date: 2026-10-31
 * @license: MIT
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 *
 * Casuro's copy. Kept from Kokonut: a run of tool calls is one quiet line -
 * a spinner and "Working" while any call runs, then the calls' icons
 * stacked beside "Used N tools" - that opens onto the calls, hung from a
 * rule. Changed: the calls under the line are the caller's own rows
 * (`children`), since a thread's rows open onto each call's input and
 * result; the line is open while the run is going and folds when it ends,
 * with no delay and no answer of its own; calls are not timed; there is no
 * demo data; and it wears the brand tokens at the size of the text around
 * it.
 */

import { ChevronRight } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * The states an AI SDK tool part goes through, so `part.state` can be passed
 * straight in. `output-available`, `output-error` and `output-denied` end
 * a call; the rest show it running.
 */
export type ToolCallState =
  | "input-streaming"
  | "input-available"
  | "approval-requested"
  | "approval-responded"
  | "output-available"
  | "output-error"
  | "output-denied";

export interface ToolCallItem {
  /** Stable across renders, e.g. the part's `toolCallId`. */
  id: string;
  /** The tool's name, such as `web_search`. */
  tool: string;
  state: ToolCallState;
  /** Drawn in the folded stack, at 10px. */
  icon: ReactNode;
}

export interface AIToolCallsProps {
  /** The calls in this run, oldest first. */
  calls: ToolCallItem[];
  /** The calls as rows, drawn under the line while it is open. */
  children: ReactNode;
  className?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** The folded stack shows this many icons; the rest are in the count. */
const STACK_MAX = 5;

const ended = (state: ToolCallState) =>
  state === "output-available" || state === "output-error" || state === "output-denied";

const failed = (state: ToolCallState) => state === "output-error" || state === "output-denied";

export default function AIToolCalls({ calls, children, className }: AIToolCallsProps) {
  const listId = useId();
  const finished = calls.length > 0 && calls.every((call) => ended(call.state));
  const failures = calls.filter((call) => failed(call.state)).length;
  const summary = `Used ${calls.length} ${calls.length === 1 ? "tool" : "tools"}${failures > 0 ? `, ${failures} failed` : ""}`;
  // Open while the run is going and folded once it ends, unless the person
  // has said otherwise by pressing the line.
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? !finished;

  return (
    <MotionConfig reducedMotion="user">
      <div className={cn("w-full", className)} data-state={finished ? "done" : "running"}>
        <button
          aria-controls={listId}
          aria-expanded={open}
          className="group flex h-6 cursor-pointer items-center gap-2 rounded-md text-xs outline-hidden focus-visible:ring-2 focus-visible:ring-casuro-dark/15"
          onClick={() => setChoice(!open)}
          type="button"
        >
          <AnimatePresence initial={false} mode="popLayout">
            {finished ? (
              <motion.span
                animate={{ opacity: 1 }}
                className="flex items-center"
                initial={{ opacity: 0 }}
                key="stack"
                transition={{ duration: 0.2 }}
              >
                <IconStack calls={calls} />
              </motion.span>
            ) : (
              <motion.span className="flex size-5 items-center justify-center" exit={{ opacity: 0 }} key="spin">
                <Spinner />
              </motion.span>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              className={cn(
                "font-medium transition-colors duration-150",
                finished ? "text-casuro-dark/60 group-hover:text-casuro-dark" : "text-casuro-dark"
              )}
              exit={{ opacity: 0, y: -4, filter: "blur(2px)" }}
              initial={{ opacity: 0, y: 4, filter: "blur(2px)" }}
              key={finished ? "used" : "working"}
              transition={{ duration: 0.2, ease: EASE_OUT }}
            >
              {finished ? summary : "Working"}
            </motion.span>
          </AnimatePresence>
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3 text-casuro-dark/40 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
              open && "rotate-90"
            )}
          />
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              animate={{ height: "auto", opacity: 1 }}
              className="overflow-hidden"
              exit={{ height: 0, opacity: 0 }}
              id={listId}
              initial={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
            >
              <div className="ml-[9.5px] border-casuro-dark/10 border-l pt-0.5 pl-2.5">{children}</div>
            </motion.div>
          )}
        </AnimatePresence>
        <p aria-live="polite" className="sr-only">
          {finished ? summary : "Working"}
        </p>
      </div>
    </MotionConfig>
  );
}

function IconStack({ calls }: { calls: ToolCallItem[] }) {
  // The latest calls: a long run is a stack of the same few tools anyway.
  const shown = calls.slice(-STACK_MAX);
  return shown.map((call, i) => (
    <span
      className={cn(
        "-ml-1.5 flex size-5 items-center justify-center rounded-full ring-1 first:ml-0 [&_svg]:size-2.5",
        failed(call.state)
          ? "bg-destructive/10 text-destructive ring-destructive/25"
          : "bg-background text-casuro-dark/60 ring-casuro-dark/8"
      )}
      key={call.id}
      style={{ zIndex: shown.length - i }}
    >
      {call.icon}
    </span>
  ));
}

function Spinner() {
  return (
    <motion.svg
      animate={{ rotate: 360 }}
      aria-hidden="true"
      className="size-3.5 text-casuro-dark"
      fill="none"
      transition={{ duration: 0.6, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
      viewBox="0 0 16 16"
    >
      <circle cx="8" cy="8" opacity="0.15" r="6.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 1.75a6.25 6.25 0 0 1 6.25 6.25" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
    </motion.svg>
  );
}
