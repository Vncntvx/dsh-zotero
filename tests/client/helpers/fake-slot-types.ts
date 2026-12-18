/**
 * Slot registration records observed by the browser-half apply tests.
 */

export interface FakeSlotsEntry {
  name: string
  options: Record<string, unknown>
  component: unknown
}

export interface FakeInjectedEntry {
  name: string
  register: () => FakeSlotsEntry | undefined
  /** False once the disposer the inject call returned has run (withdrawn). */
  active: boolean
}
