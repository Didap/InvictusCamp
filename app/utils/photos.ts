/** The text of a photo of a lodging for who cannot see it: its caption, or «Foto 2 di Camera 3 (B&B Melina)». */
export function photoAlt(photo: { caption: string | null }, index: number, lodging: string): string {
  return photo.caption || `Foto ${index + 1} di ${lodging}`
}

/** The longest side of a photo once made smaller: enough for a laptop screen, light on a phone. */
const PHOTO_MAX_SIDE = 1600

/**
 * A photo ready to upload: at most PHOTO_MAX_SIDE pixels a side, as a JPEG. A photo from a phone weighs a few MB
 * and the families open it on their phone; drawing it again also leaves out the data written in the file, such
 * as where it was taken. The photo as it is only when the browser cannot draw it.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  let image: ImageBitmap | undefined
  const canvas = document.createElement('canvas')
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(image.width, image.height))
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const context = canvas.getContext('2d')
    if (!context) return file
    // A PNG may be transparent, a JPEG cannot: white behind it.
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    return blob ? new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg' }) : file
  } catch {
    return file
  } finally {
    // Freed now, not when the browser gets round to it: Safari on a phone holds little canvas memory per page.
    image?.close()
    canvas.width = canvas.height = 0
  }
}
