declare module 'reader-pdf-assets' {
  export const stylesheet: string
  export const workerSource: string
  export const binaryAssets: Readonly<Record<string, Readonly<Record<string, string>>>>
}
