import type { ZoteroSavedSearchCondition } from './types.js';
/** Keep the actual values and operators visible when two rule sets differ. */
export declare function describeConditions(conditions: readonly ZoteroSavedSearchCondition[]): string;
/** Return undefined when any saved-search condition row is malformed. */
export declare function normalizeSavedSearchConditions(value: unknown): ZoteroSavedSearchCondition[] | undefined;
//# sourceMappingURL=normalize-saved-search.d.ts.map