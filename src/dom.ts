// Small helpers that every area of the panel uses.

export const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

/** For a button whose label a narrow panel hides. */
export function setLabel(button: HTMLElement, label: string, title: string): void {
  button.querySelector('.label')!.textContent = label
  button.title = title
  button.setAttribute('aria-label', label)
}

/** Orca was busy. Any other change that it refuses waits for the next edit or for the retry button. */
export const isBusy = (error: unknown): boolean => (error as { retryable?: unknown } | null | undefined)?.retryable === true

/** How long to wait before a busy storage is asked again. */
export const RETRY_MS = 5_000
/** How long a note stands in place of the status. */
export const NOTE_MS = 4_000
