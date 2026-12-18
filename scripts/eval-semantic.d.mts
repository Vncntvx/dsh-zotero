export interface EvalSemanticOptions {
  readonly help: boolean
  readonly model: string
  readonly spec?: import('../lib/enrichment-model-catalog.js').SemanticModelEntry
  readonly dir?: string
  readonly corpusPath?: string
  readonly json: boolean
}

export declare const DEFAULT_CORPUS: readonly string[]
export declare function optionsOf(argv: readonly string[]): EvalSemanticOptions
export declare function loadPinnedTokenizer(
  spec: import('../lib/enrichment-model-catalog.js').SemanticModelEntry,
  dir: string,
  signal: AbortSignal | undefined,
  createTokenizer?: typeof import('../lib/enrichment/semantic/tokenizer.js').createEmbeddingTokenizer,
): Promise<import('../lib/enrichment/semantic/tokenizer.js').EmbeddingTokenizer>
export declare function main(argv?: readonly string[]): Promise<void>
