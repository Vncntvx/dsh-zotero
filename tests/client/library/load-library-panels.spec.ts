import { expect, it } from 'vitest'
import { loadLibraryPanel } from '../../../src/client/components/library/load-library-panel.ts'
import { loadLibraryWriteUi } from '../../../src/client/components/library/load-library-write-ui.ts'

it('returns to the static panel bundle when async chunks are unavailable', () => {
  expect(loadLibraryPanel()).toBeUndefined()
  expect(loadLibraryWriteUi()).toBeUndefined()
})
