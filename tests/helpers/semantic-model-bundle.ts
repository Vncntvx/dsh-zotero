/** Synthetic, tiny model assets shared by host-manager and CLI installer tests. */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  SemanticModelEntry,
  SemanticModelManifest,
} from '../../src/enrichment-model-catalog.ts'
import type { DownloadClientDeps, FetchLike } from '../../src/enrichment/model-download-client.ts'

export const modelBytes: Readonly<Record<string, Buffer>> = {
  'config.json': Buffer.from('alpha'),
  'onnx/model_quantized.onnx': Buffer.from('beta!'),
}

export const tinyModel: SemanticModelEntry = {
  key: 'balanced',
  physicalKey: 'wp4-tiny',
  label: 'Synthetic installer fixture',
  physicalModel: 'Synthetic installer fixture',
  shortModel: 'Synthetic',
  note: 'Synthetic bytes; no inference or external model download.',
  modelId: 'test/wp4-tiny',
  revision: 'b'.repeat(40),
  dimension: 2,
  maxTokens: 16,
  languages: ['*'],
  license: 'MIT',
  pooling: 'mean',
  normalize: true,
  queryPrefix: '',
  documentPrefix: '',
  files: Object.entries(modelBytes).map(([path, bytes]) => ({
    path,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })),
}

export async function activeModelDir(root: string, physicalKey: string): Promise<string> {
  const pointer = JSON.parse(await readFile(join(root, physicalKey, 'active.json'), 'utf8'))
  return join(root, physicalKey, 'releases', pointer.release)
}

export async function activeModelJson(
  root: string,
  physicalKey: string,
  file: string,
): Promise<unknown> {
  return JSON.parse(await readFile(join(await activeModelDir(root, physicalKey), file), 'utf8'))
}

/** Independently specified schema-2 commit marker for the synthetic bundle. */
export function tinyManifest(): SemanticModelManifest {
  return {
    schema: 2,
    key: tinyModel.key,
    physicalKey: tinyModel.physicalKey,
    modelId: tinyModel.modelId,
    revision: tinyModel.revision,
    dimension: tinyModel.dimension,
    maxTokens: tinyModel.maxTokens,
    pooling: tinyModel.pooling,
    normalize: tinyModel.normalize,
    queryPrefix: tinyModel.queryPrefix,
    documentPrefix: tinyModel.documentPrefix,
    files: Object.fromEntries(tinyModel.files.map(({ path, ...entry }) => [path, entry])),
  }
}

export async function writeTinyBundle(
  root: string,
  marker: unknown = tinyManifest(),
): Promise<string> {
  const physicalDir = join(root, tinyModel.physicalKey)
  const release = `r-${'1'.repeat(32)}`
  const dir = join(physicalDir, 'releases', release)
  for (const [path, bytes] of Object.entries(modelBytes)) {
    await mkdir(dirname(join(dir, path)), { recursive: true })
    await writeFile(join(dir, path), bytes)
  }
  if (marker !== undefined) await writeFile(join(dir, 'manifest.json'), JSON.stringify(marker))
  await mkdir(physicalDir, { recursive: true })
  await writeFile(join(physicalDir, 'active.json'), JSON.stringify({ version: 1, release }))
  return dir
}

export function modelResponse(url: string): Awaited<ReturnType<FetchLike>> {
  const path = new URL(url).pathname.split(`/resolve/${tinyModel.revision}/`)[1]
  const bytes = path === undefined ? undefined : modelBytes[path]
  if (bytes === undefined) throw new Error(`Unscripted model URL: ${url}`)
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    }),
  }
}

/** The only substituted boundaries are HTTP/DNS and its connection handle. */
export function modelClient(
  fetch: FetchLike = async (url) => modelResponse(url),
): DownloadClientDeps {
  return {
    fetch,
    resolver: async () => [{ address: '93.184.216.34', family: 4 }],
    dispatcher: () => ({ dispatcher: {}, close: async () => {} }),
  }
}
