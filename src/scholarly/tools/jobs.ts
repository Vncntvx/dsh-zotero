/**
 * Background-job envelope shared by the long scholarly tools.
 *
 * Foreground calls expose bounded evidence facts in tool metadata. The
 * shared runner attaches a durable result to background calls when Core's
 * delivery services are available, and the job's original text stays
 * readable.
 *
 * The two arm schemas and the arm renderer are the shared ones in
 * `src/job-runner.ts`; this module must not spell them a second way.
 */

import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { type InferValue, type ToolExecution } from '@deepseek-ai/dsh-tools'
import {
  BACKGROUND_OUTPUT_PROPERTIES,
  PROMOTED_OUTPUT_PROPERTIES,
  executeWithJobs,
  isJobArm,
  renderJobArm,
  type JobArmResult,
} from '../../job-runner.js'
import { textOfBlocks } from '../../tools/present.js'
import type { ZoteroProgressEvent } from '../../types.js'
import type { ScholarlyToolHost } from './common.js'
import {
  SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR,
  scholarlyPresentation,
  scholarlyResearchFacts,
  type ScholarlyToolOutput,
} from './common.js'

/**
 * Largest scholarly job result the shared runner declares, in UTF-8 bytes.
 *
 * The full-text reader is bounded by the `maxContentChars` schema maximum
 * (50 000 characters); at the worst case of three bytes per character plus the
 * JSON envelope and progress lines, 256 KiB still bounds one model-facing read
 * without clipping a legal result.
 */
export const SCHOLARLY_JOB_OUTPUT_LIMIT_BYTES = 256 * 1024

/** The scholarly output schema: two shared job arms plus the text receipt. */
const SCHOLARLY_JOB_OUTPUT_SCHEMA = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: BACKGROUND_OUTPUT_PROPERTIES,
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: PROMOTED_OUTPUT_PROPERTIES,
    },
    SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR.schema,
  ],
} as const

/** One scholarly tool result: a job arm or the text receipt. */
type ScholarlyJobOutput = InferValue<typeof SCHOLARLY_JOB_OUTPUT_SCHEMA>

/** Render one scholarly result, including the shared promotion reason. */
function renderScholarlyJobOutput(_args: unknown, value: ScholarlyJobOutput): ContentBlock[] {
  if (isJobArm(value)) return renderJobArm(value)
  return SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR.render({}, value)
}

/** The scholarly output descriptor with the two job arms. */
export const SCHOLARLY_JOB_OUTPUT_DESCRIPTOR = {
  schema: SCHOLARLY_JOB_OUTPUT_SCHEMA,
  render: renderScholarlyJobOutput,
  presentationMeta: (_args: unknown, value: ScholarlyJobOutput) =>
    isJobArm(value) ? value : scholarlyPresentation(value),
} as const

/**
 * Run one long scholarly operation through the shared job policy.
 * @param options - the tool execution, label, body, and explicit-background flag.
 * @returns the body's value, or the background/promoted job arm.
 */
export async function runScholarlyJob<T extends ScholarlyToolOutput>(options: {
  readonly host: ScholarlyToolHost
  readonly exec: ToolExecution
  readonly label: string
  readonly run: (
    signal: AbortSignal,
    onProgress: (event: ZoteroProgressEvent) => void,
  ) => Promise<T>
  readonly runInBackground: boolean
}): Promise<T | JobArmResult> {
  return executeWithJobs({
    runner: options.host.jobRunner(),
    exec: options.exec,
    label: options.label,
    kind: 'scholarly',
    outputLimitBytes: SCHOLARLY_JOB_OUTPUT_LIMIT_BYTES,
    run: async (signal, onProgress) => await options.run(signal, onProgress),
    renderResult: (value) => textOfBlocks(renderScholarlyJobOutput({}, value)),
    deliveryFacts: (value) => ({
      ...scholarlyResearchFacts(value),
      card: { version: 1, ...(value.cardFacts ?? {}) },
    }),
    runInBackground: options.runInBackground,
    policy: options.host.jobPolicy(),
  })
}
