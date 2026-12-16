// When to autosave: after a pause in typing, and at least this often while typing goes on.
const PAUSE_MS = 800
const LONGEST_MS = 3_000

export class AutosaveTimer {
  private timer: ReturnType<typeof setTimeout> | undefined
  private typingSince: number | null = null

  constructor(private readonly save: () => void) {}

  get waiting(): boolean {
    return this.timer !== undefined
  }

  /** Text changed. */
  typed(): void {
    this.typingSince ??= Date.now()
    const longest = this.typingSince + LONGEST_MS - Date.now()
    this.start(Math.max(0, Math.min(PAUSE_MS, longest)))
  }

  start(delay: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(this.save, delay)
  }

  stop(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.typingSince = null
  }
}
