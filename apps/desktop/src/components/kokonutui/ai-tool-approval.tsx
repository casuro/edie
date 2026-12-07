"use client";

/**
 * @author: @kokonutui
 * @description: AI Tool Approval
 * @version: 1.0.0
 * @date: 2026-10-15
 * @license: MIT
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 *
 * Adapted for Edie: Casuro's tokens, one flat tray, no demo run and no trace of decided calls (the
 * chat already lists every step). What is left is the card that asks.
 */

import { FilePen, Globe, ShieldCheck, SquareTerminal, Wrench } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export interface ToolCall {
  id: string;
  /** What kind of thing is asked for: `bash`, `file`, `web`, `access` or `tool`. Picks the icon. */
  tool: string;
  /** What the agent wants to do, in plain words: "Run a command". */
  title: string;
  /** The command, files or site, shown as code. */
  input: string;
  /** Asked every time: there is no "don't ask again" for this one. */
  once?: boolean;
}

interface AIToolApprovalProps {
  /** The calls waiting for an answer, oldest first. */
  calls: ToolCall[];
  /** `always` is true when the person chose to stop being asked for the rest of the session. */
  onRespond: (id: string, approved: boolean, always: boolean) => void;
  className?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

function ToolIcon({ tool }: { tool: string }) {
  const className = "size-4";
  if (tool === "bash") return <SquareTerminal aria-hidden="true" className={className} />;
  if (tool === "file") return <FilePen aria-hidden="true" className={className} />;
  if (tool === "web") return <Globe aria-hidden="true" className={className} />;
  if (tool === "access") return <ShieldCheck aria-hidden="true" className={className} />;
  return <Wrench aria-hidden="true" className={className} />;
}

function ApprovalCard({ call, onRespond }: { call: ToolCall; onRespond: (approved: boolean, always: boolean) => void }) {
  const [always, setAlways] = useState(false);
  const alwaysId = useId();
  const titleId = useId();

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape bubbles up from the card's own buttons and checkbox
    <section
      aria-labelledby={titleId}
      className="rounded-xl bg-background p-3 outline-hidden"
      data-call-id={call.id}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onRespond(false, false);
        }
      }}
      // Focus target when the previous card is decided from the keyboard.
      tabIndex={-1}
    >
      <header className="mb-2.5 flex items-center gap-2 text-casuro-dark">
        <span className="flex size-4 shrink-0 items-center justify-center text-casuro-dark/60">
          <ToolIcon tool={call.tool} />
        </span>
        <h2 className="font-medium text-sm" id={titleId}>
          {call.title}
        </h2>
      </header>
      {call.input && (
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-casuro-muted px-3 py-2.5 font-mono text-[12.5px] text-casuro-dark leading-relaxed">
          {call.tool === "bash" && (
            <span aria-hidden="true" className="select-none text-casuro-dark/35">
              ${" "}
            </span>
          )}
          {call.input}
        </pre>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!call.once && (
          <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-casuro-dark/60" htmlFor={alwaysId}>
            <input checked={always} className="peer sr-only" id={alwaysId} onChange={(event) => setAlways(event.target.checked)} type="checkbox" />
            <span
              aria-hidden="true"
              className="flex size-4 items-center justify-center rounded-[5px] ring-1 ring-casuro-dark/25 ring-inset transition-colors duration-150 ease-out peer-checked:bg-casuro-dark peer-checked:ring-casuro-dark peer-focus-visible:outline-2 peer-focus-visible:outline-casuro-dark/40 peer-focus-visible:outline-offset-2"
            >
              <svg aria-hidden="true" className="size-3 text-casuro-dark-foreground" fill="none" viewBox="0 0 12 12">
                <path
                  d="M2.5 6.2 5 8.5l4.5-5"
                  pathLength={1}
                  stroke="currentColor"
                  strokeDasharray={1}
                  strokeDashoffset={always ? 0 : 1}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.6}
                  style={{ transition: `stroke-dashoffset ${always ? 200 : 100}ms cubic-bezier(0.23, 1, 0.32, 1)` }}
                />
              </svg>
            </span>
            Don't ask again
          </label>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            className="h-8 cursor-pointer rounded-full px-3.5 text-sm text-casuro-dark/70 outline-hidden transition-colors duration-150 hover:bg-casuro-muted hover:text-casuro-dark focus-visible:ring-2 focus-visible:ring-casuro-dark/30"
            onClick={() => onRespond(false, false)}
            type="button"
          >
            Deny
          </button>
          <button
            className="h-8 cursor-pointer rounded-full bg-casuro-dark px-4 font-medium text-casuro-dark-foreground text-sm outline-hidden transition-transform duration-150 focus-visible:ring-2 focus-visible:ring-casuro-dark/40 focus-visible:ring-offset-1 active:scale-[0.97]"
            onClick={() => onRespond(true, always)}
            type="button"
          >
            Allow
          </button>
        </div>
      </div>
    </section>
  );
}

export default function AIToolApproval({ calls, onRespond, className }: AIToolApprovalProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Set when the user decides with focus inside, so the next card takes focus
  // instead of it falling back to the page.
  const refocusRef = useRef(false);
  const respond = (id: string, approved: boolean, always: boolean) => {
    refocusRef.current = Boolean(rootRef.current?.contains(document.activeElement));
    onRespond(id, approved, always);
  };

  const current = calls[0];
  const currentId = current?.id;
  useEffect(() => {
    if (!(currentId && refocusRef.current)) {
      return;
    }
    refocusRef.current = false;
    rootRef.current?.querySelector<HTMLElement>(`[data-call-id="${CSS.escape(currentId)}"]`)?.focus();
  }, [currentId]);

  return (
    <MotionConfig reducedMotion="user">
      <div className={cn("w-full", className)} ref={rootRef}>
        <AnimatePresence initial={false} mode="popLayout">
          {current ? (
            <motion.div
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              className="rounded-2xl bg-casuro-muted p-1.5"
              exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
              initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
              key={current.id}
              transition={{ duration: 0.22, ease: EASE_OUT }}
            >
              {calls.length > 1 && <p className="px-2.5 pt-0.5 pb-1.5 text-xs text-casuro-dark/55 tabular-nums">1 of {calls.length} waiting</p>}
              <ApprovalCard call={current} onRespond={(approved, always) => respond(current.id, approved, always)} />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
