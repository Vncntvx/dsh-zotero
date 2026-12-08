export function auditDictionary(
  source: string,
  dictionary: { file: string; name: string; prose?: readonly string[] },
  verbose?: boolean,
): { total: number; failures: string[] }
