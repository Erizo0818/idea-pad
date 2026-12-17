// The one storage that every area of the panel uses.
import { browserCopy } from './lib/copy'
import { SharedStorage } from './lib/shared-storage'

export const storage = new SharedStorage(orca.storage, browserCopy())
