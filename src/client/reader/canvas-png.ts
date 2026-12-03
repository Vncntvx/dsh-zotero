export function canvasPng(
  canvas: HTMLCanvasElement,
  errorMessage = 'Could not encode the image.',
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error(errorMessage))
    }, 'image/png')
  })
}
