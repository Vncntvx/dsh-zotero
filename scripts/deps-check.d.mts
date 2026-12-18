export function registryVersionsOf(
  packument: unknown,
  range: string,
  constraint?: string,
): { wanted: string; latest: string; eligible: string; outsideRange: boolean }

export function upgradeConstraint(name: string): { range?: string; reason: string } | undefined
