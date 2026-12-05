const SIZE = 256

/** Crops a picked picture to a small square JPEG, as a data URL. */
export async function toPhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    const context = canvas.getContext('2d')
    // JPEG has no transparency.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, SIZE, SIZE)
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      SIZE,
      SIZE,
    )
    return canvas.toDataURL('image/jpeg', 0.8)
  } catch {
    throw new Error('This picture could not be opened. Choose a JPG or PNG photo.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
