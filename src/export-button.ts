// A button that saves the data as a file. The data is read before the click: Orca opens its dialog
// only right after one, and to read everything can take longer than that.
import { toFile } from './lib/backup'
import { today } from './lib/dates'
import type { Data } from './lib/layer'
import { reasonText, type Text } from './lib/i18n'

export class ExportButton {
  private data: Data | null = null

  constructor(
    private readonly button: HTMLButtonElement,
    private readonly text: () => Text,
    /** Gets what happened, and whether it went wrong. */
    private readonly say: (message: string, bad: boolean) => void
  ) {
    button.addEventListener('click', () => void this.save())
  }

  /** Null for data that is still being read. */
  offer(data: Data | null): void {
    this.data = data
    this.button.disabled = !data
  }

  private async save(): Promise<void> {
    if (!this.data) return
    const now = new Date()
    this.button.disabled = true
    try {
      if (!orca.files) throw new Error(this.text().noSaveDialog)
      const { status } = await orca.files.saveAs({
        suggestedName: `idea-pad-${today(now)}.json`,
        mimeType: 'application/json',
        data: toFile(this.data, now)
      })
      if (status === 'saved') this.say(this.text().exported, false)
    } catch (error) {
      this.say(this.text().exportFailed(reasonText(this.text(), error)), true)
    } finally {
      this.button.disabled = !this.data
    }
  }
}
