import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ZoteroLibraryRestoreRequestView,
  ZoteroLibraryWriteResultView,
} from '../../../contract.ts'
import { loadLibraryWriteUi } from './load-library-write-ui.ts'

export function LibraryRestoreActionLoader(props: {
  readonly t: TranslateNS<'zotero'>
  readonly ref: string
  readonly restore: (
    request: ZoteroLibraryRestoreRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly refresh: () => void
  readonly report: (notice: { kind: 'status' | 'alert'; text: string }) => void
}): ReactNode {
  const [ui, setUi] = useState<Awaited<ReturnType<typeof loadLibraryWriteUi>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void Promise.resolve()
      .then(loadLibraryWriteUi)
      .then(
        (loaded) => {
          if (!active) return
          if (typeof loaded?.LibraryRestoreAction === 'function') setUi(loaded)
          else setFailed(true)
        },
        () => {
          if (active) setFailed(true)
        },
      )
    return () => {
      active = false
    }
  }, [])
  if (ui) return <ui.LibraryRestoreAction {...props} />
  return failed ? null : <span role="status" aria-busy="true" />
}
