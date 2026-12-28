import { asRecord, asString } from './json.js';
/** Keep the actual values and operators visible when two rule sets differ. */
export function describeConditions(conditions) {
    return (conditions
        .map(({ condition, operator, value }) => `${condition} ${operator} ${JSON.stringify(value)}`)
        .join('\n') || 'No conditions');
}
/** Return undefined when any saved-search condition row is malformed. */
export function normalizeSavedSearchConditions(value) {
    if (!Array.isArray(value))
        return undefined;
    const out = [];
    for (const row of value) {
        const record = asRecord(row);
        const condition = asString(record?.condition);
        const operator = asString(record?.operator);
        const matched = asString(record?.value);
        if (condition === undefined || operator === undefined || matched === undefined)
            return undefined;
        out.push({ condition, operator, value: matched });
    }
    return out;
}
//# sourceMappingURL=normalize-saved-search.js.map