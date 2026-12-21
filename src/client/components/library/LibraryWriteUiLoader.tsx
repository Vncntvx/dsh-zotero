import type { ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ZoteroLibraryRestoreRequestView,
  ZoteroLibraryWriteResultView,
} from '../../../contract.ts'
import { loadLibraryWriteUi } from './load-library-write-ui.ts'
import { useLazyModule } from '../useLazyModule.ts'

export function LibraryRestoreActionLoader(props: {
  readonly t: TranslateNS<'zotero'>
  readonly ref: string
  readonly restore: (
    request: ZoteroLibraryRestoreRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly refresh: () => void
  readonly awaitingReadback?: boolean
  readonly report: (notice: { kind: 'status' | 'alert'; text: string }) => void
}): ReactNode {
  const { module: ui, failed } = useLazyModule(loadLibraryWriteUi, 'LibraryRestoreAction')
  if (ui) return <ui.LibraryRestoreAction {...props} />
  return failed ? null : <span role="status" aria-busy="true" />
}
