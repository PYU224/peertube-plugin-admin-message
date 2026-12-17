import { randomUUID } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { appendFile, copyFile, mkdir, open, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginStorageManager } from '@peertube/peertube-types'
import {
  ALLOWED_IMAGE_TYPES,
  type AdminImage,
  type AllowedMimeType,
  type ApiErrorCode,
  MAX_IMAGES,
  STORED_FILE_PATTERN,
  UUID_PATTERN
} from '../shared/constants'

const STORAGE_KEY = 'images'

// Files not referenced by the stored list are deleted when older than this
// (a younger file may belong to an operation still running in another PeerTube process).
const ORPHAN_MIN_AGE_MS = 10 * 60 * 1000
// Unfinished chunked uploads are deleted after this delay.
const UPLOAD_MAX_AGE_MS = 60 * 60 * 1000

export class StoreError extends Error {
  constructor (readonly code: ApiErrorCode, readonly status: number, message: string) {
    super(message)
  }
}

interface Logger {
  info: (msg: string) => void
  warn: (msg: string) => void
  error: (msg: string, meta?: unknown) => void
}

export function detectImageType (header: Buffer): AllowedMimeType | null {
  if (header.length >= 8 && header.subarray(0, 8).equals(Buffer.from([ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ]))) {
    return 'image/png'
  }
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg'
  }
  if (header.length >= 6) {
    const sig = header.subarray(0, 6).toString('latin1')
    if (sig === 'GIF87a' || sig === 'GIF89a') return 'image/gif'
  }
  if (header.length >= 12 && header.subarray(0, 4).toString('latin1') === 'RIFF' && header.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp'
  }
  return null
}

function isStoredImage (value: unknown): value is AdminImage {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.id === 'string' && UUID_PATTERN.test(v.id) &&
    typeof v.file === 'string' && STORED_FILE_PATTERN.test(v.file) &&
    typeof v.link === 'string' && typeof v.alt === 'string' &&
    typeof v.mimeType === 'string' && v.mimeType in ALLOWED_IMAGE_TYPES
}

export class ImageStore {
  readonly directory: string
  readonly uploadDirectory: string

  // Serializes changes made by this process (the list is read, modified and written back).
  private queue: Promise<unknown> = Promise.resolve()

  constructor (
    dataDirectory: string,
    private readonly storageManager: PluginStorageManager,
    private readonly logger: Logger
  ) {
    this.directory = join(dataDirectory, 'images')
    this.uploadDirectory = join(this.directory, 'uploads')
  }

  async init () {
    await mkdir(this.uploadDirectory, { recursive: true })
  }

  // ---------------------------------------------------------------- Read

  async list (): Promise<AdminImage[]> {
    const raw = await this.storageManager.getData<unknown>(STORAGE_KEY)
    return Array.isArray(raw) ? raw.filter(isStoredImage) : []
  }

  /** Absolute path of a stored file. The name must match STORED_FILE_PATTERN (no path traversal possible). */
  filePath (file: string): string | null {
    if (!STORED_FILE_PATTERN.test(file)) return null
    return join(this.directory, file)
  }

  // ---------------------------------------------------------------- Chunked uploads

  async createUpload (): Promise<string> {
    await this.cleanupUploads(UPLOAD_MAX_AGE_MS)

    const uploadId = randomUUID()
    await writeFile(this.uploadPath(uploadId), Buffer.alloc(0), { flag: 'wx', mode: 0o600 })
    return uploadId
  }

  /** Appends a chunk at `offset`. Returns the new size. */
  async appendUpload (uploadId: string, offset: number, chunk: Buffer, maxSize: number): Promise<number> {
    const path = this.requireUploadPath(uploadId)
    const current = await this.sizeOf(path)

    if (current === null) throw new StoreError('not_found', 404, 'Unknown upload')
    if (offset !== current) throw new StoreError('invalid_offset', 409, `Expected offset ${current}`)
    if (current + chunk.length > maxSize) {
      await this.unlinkQuiet(path)
      throw new StoreError('file_too_large', 413, 'File is too large')
    }

    await appendFile(path, chunk)
    return current + chunk.length
  }

  async abortUpload (uploadId: string) {
    await this.unlinkQuiet(this.requireUploadPath(uploadId))
  }

  /**
   * Turns a finished upload into a new image, or into the new file of an existing image (replaceId).
   * When replacing, the previous file is deleted once the list has been saved.
   */
  async finishUpload (options: { uploadId: string, link: string, alt: string, replaceId?: string }): Promise<AdminImage> {
    const uploadPath = this.requireUploadPath(options.uploadId)

    const size = await this.sizeOf(uploadPath)
    if (size === null) throw new StoreError('not_found', 404, 'Unknown upload')
    if (size === 0) {
      await this.unlinkQuiet(uploadPath)
      throw new StoreError('empty_file', 400, 'The file is empty')
    }

    const mimeType = detectImageType(await this.readHeader(uploadPath))
    if (!mimeType) {
      await this.unlinkQuiet(uploadPath)
      throw new StoreError('unsupported_type', 415, 'Only PNG, JPEG, GIF and WebP images are accepted')
    }

    return this.exclusive(async () => {
      const list = await this.list()
      const replaceIndex = options.replaceId ? list.findIndex(i => i.id === options.replaceId) : -1

      if (options.replaceId && replaceIndex === -1) {
        await this.unlinkQuiet(uploadPath)
        throw new StoreError('not_found', 404, 'Unknown image')
      }
      if (!options.replaceId && list.length >= MAX_IMAGES) {
        await this.unlinkQuiet(uploadPath)
        throw new StoreError('too_many_images', 409, `At most ${MAX_IMAGES} images can be registered`)
      }

      const file = `${randomUUID()}.${ALLOWED_IMAGE_TYPES[mimeType]}`
      const finalPath = join(this.directory, file)
      await this.moveFile(uploadPath, finalPath)

      const now = new Date().toISOString()
      let image: AdminImage
      let previousFile: string | undefined
      const newList = [ ...list ]

      if (replaceIndex !== -1) {
        const previous = list[replaceIndex]
        previousFile = previous.file
        image = { ...previous, file, mimeType, size, link: options.link, alt: options.alt, updatedAt: now }
        newList[replaceIndex] = image
      } else {
        image = { id: randomUUID(), file, mimeType, size, link: options.link, alt: options.alt, createdAt: now, updatedAt: now }
        newList.push(image)
      }

      try {
        await this.save(newList)
      } catch (err) {
        await this.unlinkQuiet(finalPath)
        throw err
      }

      if (previousFile) await this.deleteStoredFile(previousFile)

      return image
    })
  }

  // ---------------------------------------------------------------- Other changes

  async updateMeta (id: string, meta: { link: string, alt: string }): Promise<AdminImage> {
    return this.exclusive(async () => {
      const list = await this.list()
      const index = list.findIndex(i => i.id === id)
      if (index === -1) throw new StoreError('not_found', 404, 'Unknown image')

      const image = { ...list[index], link: meta.link, alt: meta.alt, updatedAt: new Date().toISOString() }
      list[index] = image
      await this.save(list)
      return image
    })
  }

  async reorder (ids: string[]): Promise<AdminImage[]> {
    return this.exclusive(async () => {
      const list = await this.list()
      const byId = new Map(list.map(i => [ i.id, i ]))

      if (ids.length !== list.length || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id))) {
        throw new StoreError('invalid_body', 400, 'The order must contain every image exactly once')
      }

      const newList = ids.map(id => byId.get(id) as AdminImage)
      await this.save(newList)
      return newList
    })
  }

  async remove (id: string) {
    return this.exclusive(async () => {
      const list = await this.list()
      const image = list.find(i => i.id === id)
      if (!image) throw new StoreError('not_found', 404, 'Unknown image')

      await this.save(list.filter(i => i.id !== id))
      await this.deleteStoredFile(image.file)
    })
  }

  /** Removes every image and every file of the image directory. */
  async clear () {
    return this.exclusive(async () => {
      const list = await this.list()
      await this.save([])

      for (const image of list) {
        await this.deleteStoredFile(image.file)
      }
      await this.cleanupOrphans(0)
    })
  }

  // ---------------------------------------------------------------- Cleanup

  /** Deletes stored files that no image references any more. */
  async cleanupOrphans (minAgeMs = ORPHAN_MIN_AGE_MS): Promise<number> {
    const referenced = new Set((await this.list()).map(i => i.file))
    let removed = 0

    for (const name of await this.readDirectory(this.directory)) {
      if (!STORED_FILE_PATTERN.test(name) || referenced.has(name)) continue
      if (await this.isOlderThan(join(this.directory, name), minAgeMs)) {
        await this.unlinkQuiet(join(this.directory, name))
        removed++
      }
    }

    if (removed > 0) this.logger.info(`Admin message: removed ${removed} unused image file(s)`)
    return removed
  }

  async cleanupUploads (minAgeMs = UPLOAD_MAX_AGE_MS): Promise<number> {
    let removed = 0

    for (const name of await this.readDirectory(this.uploadDirectory)) {
      if (!/^[0-9a-f-]{36}\.part$/.test(name)) continue
      if (await this.isOlderThan(join(this.uploadDirectory, name), minAgeMs)) {
        await this.unlinkQuiet(join(this.uploadDirectory, name))
        removed++
      }
    }
    return removed
  }

  // ---------------------------------------------------------------- Internals

  private exclusive<T> (fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  private async save (list: AdminImage[]) {
    await this.storageManager.storeData(STORAGE_KEY, list)
  }

  private uploadPath (uploadId: string) {
    return join(this.uploadDirectory, `${uploadId}.part`)
  }

  private requireUploadPath (uploadId: string) {
    if (!UUID_PATTERN.test(uploadId)) throw new StoreError('not_found', 404, 'Unknown upload')
    return this.uploadPath(uploadId)
  }

  private async deleteStoredFile (file: string) {
    const path = this.filePath(file)
    if (path) await this.unlinkQuiet(path)
  }

  private async moveFile (from: string, to: string) {
    try {
      await rename(from, to)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
      await copyFile(from, to, fsConstants.COPYFILE_EXCL)
      await this.unlinkQuiet(from)
    }
  }

  private async readHeader (path: string): Promise<Buffer> {
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(16)
      const { bytesRead } = await handle.read(buffer, 0, 16, 0)
      return buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  }

  private async sizeOf (path: string): Promise<number | null> {
    try {
      return (await stat(path)).size
    } catch {
      return null
    }
  }

  private async isOlderThan (path: string, ageMs: number) {
    if (ageMs <= 0) return true
    try {
      return Date.now() - (await stat(path)).mtimeMs >= ageMs
    } catch {
      return false
    }
  }

  private async readDirectory (path: string): Promise<string[]> {
    try {
      return await readdir(path)
    } catch {
      return []
    }
  }

  private async unlinkQuiet (path: string) {
    try {
      await unlink(path)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`Admin message: cannot delete ${path}: ${(err as Error).message}`)
      }
    }
  }
}
