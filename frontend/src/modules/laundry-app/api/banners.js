import { mediaUrl, publicUrl } from './client.js'

/** The banners the admin has switched on. */
export async function fetchBanners() {
  const response = await fetch(publicUrl('/banners'))
  if (!response.ok) throw new Error('Banners could not be loaded')
  const { banners } = await response.json()
  return banners.map((banner) => ({
    ...banner,
    imageUrl: banner.imageUrl && mediaUrl(banner.imageUrl),
  }))
}
