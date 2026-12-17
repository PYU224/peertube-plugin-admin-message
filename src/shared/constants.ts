// Values shared by the server and client bundles.

export const SETTING = {
  // Message (names kept from v1.x so existing configurations keep working)
  messageEnabled: 'enable-admin-message',
  messageContent: 'admin-message-content',
  messageStyle: 'message-style',
  messageFontSize: 'font-size',
  messagePosition: 'insert-position',

  // Pages
  showOnVideo: 'show-on-video-pages',
  showOnLive: 'show-on-live-pages',

  // Images
  imagesEnabled: 'enable-banner',
  imagesPosition: 'banner-insert-position',
  imagesRotationMode: 'banner-rotation-mode',
  imagesRotationInterval: 'banner-rotation-interval',
  imagesMaxSizeMb: 'banner-max-size-mb',
  imagesManageLink: 'banner-manage-link',
  imagesSize: 'banner-size',
  imagesWidth: 'banner-width',
  imagesAlign: 'banner-align',
  imagesBorderWidth: 'banner-border-width',
  imagesBorderColor: 'banner-border-color',
  imagesBorderRadius: 'banner-border-radius',

  // Both
  samePositionOrder: 'same-position-order'
} as const

export type InsertPosition = 'before-player' | 'before-description' | 'after-description' | 'after-comments'
export const INSERT_POSITIONS: readonly InsertPosition[] = [
  'before-player',
  'before-description',
  'after-description',
  'after-comments'
]

// The images can also be placed inside the message box
export type ImagesPosition = InsertPosition | 'inside-message-top' | 'inside-message-bottom'
export const IMAGES_POSITIONS: readonly ImagesPosition[] = [ ...INSERT_POSITIONS, 'inside-message-top', 'inside-message-bottom' ]

export type ImagesSize = 'original' | 'full' | 'custom'
export type ImagesAlign = 'center' | 'left' | 'right'
export const IMAGES_BORDER_WIDTHS = [ '0', '1', '2', '4', '8' ] as const
export const IMAGES_BORDER_RADII = [ '0', '4', '8', '16' ] as const

export const DEFAULT_IMAGES_WIDTH = 600
export const MIN_IMAGES_WIDTH = 50
export const MAX_IMAGES_WIDTH = 2000

export type RotationMode = 'interval' | 'random'
export type SamePositionOrder = 'message-first' | 'images-first'

export const DEFAULT_ROTATION_INTERVAL_SECONDS = 10
export const MIN_ROTATION_INTERVAL_SECONDS = 3
export const MAX_ROTATION_INTERVAL_SECONDS = 3600

export const DEFAULT_MAX_SIZE_MB = 5
export const MIN_MAX_SIZE_MB = 0.1
export const MAX_MAX_SIZE_MB = 50

export const MAX_IMAGES = 20
export const MAX_ALT_LENGTH = 300
export const MAX_LINK_LENGTH = 2000

// Uploads are sent in chunks: PeerTube's recommended nginx configuration limits API request bodies
// to 100k, so each request must stay below that. The server accepts larger chunks if nginx allows them.
export const UPLOAD_CHUNK_SIZE = 90 * 1024
export const SERVER_MAX_CHUNK_SIZE = 1024 * 1024

// Router paths, relative to the plugin router base (/plugins/admin-message/router/).
// Avoid words such as "ad", "banner" or "promo": content blockers hide matching URLs and elements.
export const ROUTE = {
  publicList: '/media/list',
  publicFile: '/media/file', // + '/:file'
  adminList: '/admin/media',
  adminOrder: '/admin/media/order',
  adminItem: '/admin/media/:id',
  adminUploads: '/admin/media/uploads',
  adminUploadItem: '/admin/media/uploads/:uploadId',
  adminUploadFinish: '/admin/media/uploads/:uploadId/finish'
} as const

// Client route of the management page: /p/admin-message/images
export const CLIENT_ROUTE = 'admin-message/images'

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const STORED_FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|gif|webp)$/

export const ALLOWED_IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
} as const
export type AllowedMimeType = keyof typeof ALLOWED_IMAGE_TYPES

export interface PublicImage {
  id: string
  file: string
  link: string
  alt: string
}

export interface AdminImage extends PublicImage {
  mimeType: AllowedMimeType
  size: number
  createdAt: string
  updatedAt: string
}

export type ApiErrorCode =
  'not_authenticated' |
  'forbidden' |
  'not_found' |
  'invalid_body' |
  'invalid_link' |
  'invalid_alt' |
  'invalid_offset' |
  'empty_file' |
  'file_too_large' |
  'chunk_too_large' |
  'unsupported_type' |
  'too_many_images' |
  'internal'

export interface ApiError {
  error: ApiErrorCode
  message: string
}

/**
 * Normalizes a link entered by the administrator.
 * Returns '' for "no link", the normalized URL when valid, or null when invalid.
 * Only http(s) URLs and same-site absolute paths are accepted.
 */
export function normalizeLink (raw: unknown): string | null {
  if (raw === undefined || raw === null) return ''
  if (typeof raw !== 'string') return null

  const value = raw.trim()
  if (value === '') return ''
  if (value.length > MAX_LINK_LENGTH) return null

  if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) {
    return /[\s<>"'`]/.test(value) ? null : value
  }

  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

export function normalizeAlt (raw: unknown): string | null {
  if (raw === undefined || raw === null) return ''
  if (typeof raw !== 'string') return null

  // eslint-disable-next-line no-control-regex
  const value = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  if (value.length > MAX_ALT_LENGTH) return null
  return value
}

export function toBoolean (value: unknown, defaultValue: boolean): boolean {
  if (value === undefined || value === null || value === '') return defaultValue
  if (typeof value === 'boolean') return value
  if (value === 'false' || value === 0 || value === '0') return false
  if (value === 'true' || value === 1 || value === '1') return true
  return defaultValue
}

export function toNumberInRange (value: unknown, defaultValue: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? ''))
  if (!Number.isFinite(parsed)) return defaultValue
  return Math.min(max, Math.max(min, parsed))
}

export function toImagesPosition (value: unknown, defaultValue: ImagesPosition): ImagesPosition {
  return IMAGES_POSITIONS.includes(value as ImagesPosition) ? value as ImagesPosition : defaultValue
}

export function toInsertPosition (value: unknown, defaultValue: InsertPosition): InsertPosition {
  return INSERT_POSITIONS.includes(value as InsertPosition) ? value as InsertPosition : defaultValue
}
