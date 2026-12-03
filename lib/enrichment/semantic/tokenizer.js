/**
 * Tokenization for local embedding models.
 *
 * The `@huggingface/tokenizers` runtime encodes but does not pad or truncate,
 * and an embedding model's input contract needs both: every row of a batch
 * shares one padded length, and nothing longer than the model's window may
 * reach the encoder. This module owns those two rules plus the query/document
 * instruction prefixes the catalog pins.
 *
 * The HF runtime is loaded lazily by {@link createEmbeddingTokenizer}, so the
 * dependency only loads when a model actually runs.
 * @module dsh-zotero/enrichment/semantic/tokenizer
 */
/** Bound the tokenizer's own allocation before encode creates ids or masks. */
export const MAX_EMBED_TEXT_CHARS = 131_072;
function padTokenIdOf(tokenizer, config) {
    if (typeof config.pad_token_id === 'number')
        return config.pad_token_id;
    const token = typeof config.pad_token === 'string' ? config.pad_token : config.pad_token?.content;
    if (typeof token === 'string' && token !== '') {
        const id = tokenizer.token_to_id(token);
        if (id !== undefined)
            return id;
    }
    return 0;
}
/**
 * The embedding tokenizer over one loaded HF tokenizer instance.
 * @param tokenizer - the HF tokenizer (already constructed from `tokenizer.json`).
 * @param config - the model's `tokenizer_config.json`, for the pad token.
 * @param spec - the catalog entry: window, prefixes.
 */
export function embeddingTokenizerOf(tokenizer, config, spec) {
    const padId = padTokenIdOf(tokenizer, config);
    return {
        batch(texts, side) {
            const prefix = side === 'query' ? spec.queryPrefix : spec.documentPrefix;
            let sequenceLength = 0;
            const rows = texts.map((text) => {
                if (text.length + prefix.length > MAX_EMBED_TEXT_CHARS)
                    throw new RangeError(`Embedding input exceeds ${MAX_EMBED_TEXT_CHARS} characters`);
                // The poolers tolerate truncating a closing special token.
                const ids = tokenizer
                    .encode(`${prefix}${text}`, { add_special_tokens: true })
                    .ids.slice(0, spec.maxTokens);
                sequenceLength = Math.max(sequenceLength, ids.length);
                return ids;
            });
            const inputIds = new BigInt64Array(rows.length * sequenceLength).fill(BigInt(padId));
            const attentionMask = new BigInt64Array(inputIds.length);
            for (const [row, ids] of rows.entries()) {
                const start = row * sequenceLength;
                for (let position = 0; position < ids.length; position++) {
                    inputIds[start + position] = BigInt(ids[position]);
                    attentionMask[start + position] = 1n;
                }
            }
            return { inputIds, attentionMask, batchSize: rows.length, sequenceLength };
        },
    };
}
/**
 * Build the embedding tokenizer from the two on-disk JSON files.
 * @param tokenizerJson - parsed `tokenizer.json`.
 * @param tokenizerConfig - parsed `tokenizer_config.json`.
 * @param spec - the catalog entry: window, prefixes.
 */
export async function createEmbeddingTokenizer(tokenizerJson, tokenizerConfig, spec) {
    const { Tokenizer } = await import('@huggingface/tokenizers');
    const native = new Tokenizer(tokenizerJson, tokenizerConfig);
    // Delegate through the structural slice the module relies on, instead of
    // re-typing the binding's whole class.
    const tokenizer = {
        encode: (text, options) => native.encode(text, options),
        token_to_id: (token) => native.token_to_id(token),
    };
    return embeddingTokenizerOf(tokenizer, tokenizerConfig, spec);
}
//# sourceMappingURL=tokenizer.js.map