/** A one-page PDF whose text layer clears the resolver's minimum. */
export function readablePdf(): string {
  const stream =
    'BT /F1 12 Tf 72 712 Td ' + '(Readable fallback PDF text ) Tj T* '.repeat(24) + ' ET'
  return `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<<>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream\nendobj\ntrailer<</Size 5/Root 1 0 R>>\n%%EOF`
}
