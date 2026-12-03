import { useEffect, useRef, useState } from 'react'
import type { ZoteroAttachmentRowView } from '../../contract.ts'
import type { ReaderTabFace } from './reader-face.ts'

type Attachment = Pick<ZoteroAttachmentRowView, 'ref' | 'title'>

/** The source attachment row and the content type reported when it was resolved. */
export type SwitchableAttachment = Attachment & { readonly contentType: string }

export interface AttachmentSwitchOptions {
  readonly tabSignal: AbortSignal
  readonly resolve: ReaderTabFace['resolve']
  readonly switchingDisabled: boolean
  readonly onSwitch: (attachment: SwitchableAttachment) => void
}

export function useAttachmentSwitch({
  tabSignal,
  resolve,
  switchingDisabled,
  onSwitch,
}: AttachmentSwitchOptions) {
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState<string>()
  const switchScope = useRef<AbortController | null>(null)
  useEffect(() => () => switchScope.current?.abort(), [])

  const switchTo = async (attachment: Attachment) => {
    if (switchingDisabled || switchScope.current || tabSignal.aborted) return
    const controller = new AbortController()
    switchScope.current = controller
    const signal = AbortSignal.any([tabSignal, controller.signal])
    setSwitching(true)
    setSwitchError(undefined)
    try {
      const file = await resolve(attachment.ref, signal)
      if (file.ref !== attachment.ref) throw new Error('Attachment identity changed')
      if (!signal.aborted) onSwitch({ ...attachment, contentType: file.contentType })
    } catch {
      if (!signal.aborted) setSwitchError(attachment.title)
    } finally {
      switchScope.current = null
      if (!signal.aborted) setSwitching(false)
    }
  }

  return { switching, switchError, switchTo }
}
