import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Whether a caller's classes give a field its own background (a plain
 * `bg-...`, no variant). A field's dark-mode fill is only its default: it
 * must not show through a field drawn on a surface of its own, where the
 * caller asked for `bg-transparent` (docs/dark-mode.md).
 */
export function ownsBackground(className: string | undefined): boolean {
  return /(^|\s)bg-/.test(className ?? "")
}
