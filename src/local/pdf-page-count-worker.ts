import { parentPort, workerData } from 'node:worker_threads'
import { getDocument } from 'unpdf/pdfjs'

async function main(): Promise<void> {
  const task = getDocument({ data: workerData as Uint8Array, verbosity: 0, stopAtErrors: true })
  let result: { pages: number } | { reason: string }
  try {
    const document = await task.promise
    if (!Number.isSafeInteger(document.numPages) || document.numPages < 1)
      result = { reason: 'The PDF did not report a valid page count.' }
    else result = { pages: document.numPages }
  } catch (error) {
    const reason =
      error instanceof Error && error.name === 'PasswordException'
        ? 'The PDF is encrypted and needs a passphrase.'
        : 'The PDF page tree could not be parsed.'
    result = { reason }
  } finally {
    await task.destroy()
  }
  parentPort?.postMessage(result)
}

void main()
