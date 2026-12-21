/** Globals provided by the browser fixture in smoke-parsed-ui.mjs. */
interface Window {
  holdFixtureTranslation(): void
  releaseFixtureTranslation(): void
  hasFixtureTranslation(status: 'running' | 'completed'): boolean
  showFixtureBatch(): void
  activityNavigation?: {
    readonly params: {
      readonly translation?: { readonly revision: string }
      readonly batchOperationId?: string
    }
  }
  fixtureReady: Promise<void>
  showFixture(mode: string, locale?: string): void
  chosen?: number
  selected?: string
  __parsedFullParses: number
  parseCalls: { start: number; receipt: number; observe: number; kill: number }
  changeGeneration(): void
  releaseFigures(): void
  failRefresh(): void
}
