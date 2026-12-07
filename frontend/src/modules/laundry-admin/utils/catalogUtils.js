export const MAX_IMAGE_BYTES = 2 * 1024 * 1024

export const STATUS_FILTER_OPTIONS = [
  ['all', 'All'],
  ['active', 'Active'],
  ['inactive', 'Inactive'],
]

export function toSlug(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
