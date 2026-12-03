export function canCopyPng(): boolean {
  return (
    typeof ClipboardItem === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  )
}

export async function copyPngToClipboard(blob: Blob): Promise<boolean> {
  if (!canCopyPng()) return false
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch {
    return false
  }
}
