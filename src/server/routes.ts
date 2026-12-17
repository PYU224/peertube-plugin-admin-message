import type { NextFunction, Request, Response, Router } from 'express'
import type { PeerTubeHelpers, PluginSettingsManager } from '@peertube/peertube-types'
import {
  type AdminImage,
  type ApiError,
  type ApiErrorCode,
  DEFAULT_MAX_SIZE_MB,
  MAX_MAX_SIZE_MB,
  MIN_MAX_SIZE_MB,
  type PublicImage,
  ROUTE,
  SERVER_MAX_CHUNK_SIZE,
  SETTING,
  UPLOAD_CHUNK_SIZE,
  normalizeAlt,
  normalizeLink,
  toBoolean,
  toNumberInRange
} from '../shared/constants'
import { type ImageStore, StoreError } from './image-store'

// UserRole.ADMINISTRATOR. @peertube/peertube-types only provides types, so the value is not imported.
const ROLE_ADMINISTRATOR = 0
const MAX_JSON_BODY = 64 * 1024

interface Options {
  router: Router
  store: ImageStore
  peertubeHelpers: PeerTubeHelpers
  settingsManager: PluginSettingsManager
}

type Handler = (req: Request, res: Response) => Promise<unknown>

export function registerRoutes ({ router, store, peertubeHelpers, settingsManager }: Options) {
  const logger = peertubeHelpers.logger

  const handle = (fn: Handler) => (req: Request, res: Response, _next: NextFunction) => {
    fn(req, res).catch(err => {
      if (err instanceof StoreError) return sendError(res, err.status, err.code, err.message)

      logger.error('Admin message: request failed', { err })
      if (!res.headersSent) sendError(res, 500, 'internal', 'Internal error')
    })
  }

  const admin = (fn: Handler): Handler => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')

    const user = await peertubeHelpers.user.getAuthUser(res)
    if (!user) return sendError(res, 401, 'not_authenticated', 'Authentication required')
    if (user.role !== ROLE_ADMINISTRATOR) return sendError(res, 403, 'forbidden', 'Administrator role required')

    return fn(req, res)
  }

  const getMaxSize = async () => {
    const value = await settingsManager.getSetting(SETTING.imagesMaxSizeMb)
    return Math.round(toNumberInRange(value, DEFAULT_MAX_SIZE_MB, MIN_MAX_SIZE_MB, MAX_MAX_SIZE_MB) * 1024 * 1024)
  }

  // ---------------------------------------------------------------- Public

  router.get(ROUTE.publicList, handle(async (_req, res) => {
    const enabled = toBoolean(await settingsManager.getSetting(SETTING.imagesEnabled), false)
    const images = enabled ? await store.list() : []

    res.setHeader('Cache-Control', 'no-cache')
    res.json({ images: images.map(toPublicImage) })
  }))

  router.get(`${ROUTE.publicFile}/:file`, handle(async (req, res) => {
    const path = store.filePath(String(req.params.file))
    if (!path) return sendError(res, 404, 'not_found', 'Not found')

    await new Promise<void>(resolve => {
      res.sendFile(path, {
        dotfiles: 'deny',
        headers: {
          // File names change on every upload, so they can be cached forever.
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cross-Origin-Resource-Policy': 'same-site'
        }
      }, err => {
        if (err && !res.headersSent) sendError(res, 404, 'not_found', 'Not found')
        resolve()
      })
    })
  }))

  // ---------------------------------------------------------------- Admin

  router.get(ROUTE.adminList, handle(admin(async (_req, res) => {
    res.json({
      images: await store.list(),
      maxSize: await getMaxSize(),
      chunkSize: UPLOAD_CHUNK_SIZE
    })
  })))

  // Chunked upload: create → append chunks (PUT ?offset=) → finish
  router.post(ROUTE.adminUploads, handle(admin(async (_req, res) => {
    res.json({ uploadId: await store.createUpload(), chunkSize: UPLOAD_CHUNK_SIZE, maxSize: await getMaxSize() })
  })))

  router.put(ROUTE.adminUploadItem, handle(admin(async (req, res) => {
    const offset = Number(req.query.offset)
    if (!Number.isSafeInteger(offset) || offset < 0) return sendError(res, 400, 'invalid_offset', 'Invalid offset')

    const chunk = await readRawBody(req, SERVER_MAX_CHUNK_SIZE)
    if (chunk === null) {
      res.setHeader('Connection', 'close')
      return sendError(res, 413, 'chunk_too_large', 'Chunk is too large')
    }

    const received = await store.appendUpload(String(req.params.uploadId), offset, chunk, await getMaxSize())
    res.json({ received })
  })))

  router.post(ROUTE.adminUploadFinish, handle(admin(async (req, res) => {
    const body = await readJsonBody(req)
    const { link, alt } = parseMeta(body)
    const replaceId = typeof body.replaceId === 'string' && body.replaceId !== '' ? body.replaceId : undefined

    const image = await store.finishUpload({ uploadId: String(req.params.uploadId), link, alt, replaceId })
    res.json({ image })
  })))

  router.delete(ROUTE.adminUploadItem, handle(admin(async (req, res) => {
    await store.abortUpload(String(req.params.uploadId))
    res.status(204).end()
  })))

  // Must be declared before ROUTE.adminItem
  router.put(ROUTE.adminOrder, handle(admin(async (req, res) => {
    const body = await readJsonBody(req)
    if (!Array.isArray(body.ids) || body.ids.some((id: unknown) => typeof id !== 'string')) {
      return sendError(res, 400, 'invalid_body', 'ids must be an array of strings')
    }
    res.json({ images: await store.reorder(body.ids as string[]) })
  })))

  router.put(ROUTE.adminItem, handle(admin(async (req, res) => {
    const meta = parseMeta(await readJsonBody(req))
    res.json({ image: await store.updateMeta(String(req.params.id), meta) })
  })))

  router.delete(ROUTE.adminItem, handle(admin(async (req, res) => {
    await store.remove(String(req.params.id))
    res.status(204).end()
  })))

  router.delete(ROUTE.adminList, handle(admin(async (_req, res) => {
    await store.clear()
    res.status(204).end()
  })))
}

// ---------------------------------------------------------------- Helpers

function toPublicImage (image: AdminImage): PublicImage {
  return { id: image.id, file: image.file, link: image.link, alt: image.alt }
}

function sendError (res: Response, status: number, error: ApiErrorCode, message: string) {
  const body: ApiError = { error, message }
  res.status(status).json(body)
}

function parseMeta (body: Record<string, unknown>) {
  const link = normalizeLink(body.link)
  if (link === null) throw new StoreError('invalid_link', 400, 'The link must be an http(s) URL or a path starting with /')

  const alt = normalizeAlt(body.alt)
  if (alt === null) throw new StoreError('invalid_alt', 400, 'The alternative text is too long')

  return { link, alt }
}

/** Reads the request body as bytes. Returns null when it exceeds `limit`. */
async function readRawBody (req: Request, limit: number): Promise<Buffer | null> {
  if (Buffer.isBuffer(req.body)) return req.body.length > limit ? null : req.body

  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > limit) return null

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false

    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        tooLarge = true
        chunks.length = 0
        return
      }
      if (!tooLarge) chunks.push(chunk)
    })
    req.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** Returns the JSON body, whether PeerTube's body parser already read it or not. */
async function readJsonBody (req: Request): Promise<Record<string, unknown>> {
  const alreadyParsed = (req as unknown as { _body?: boolean })._body === true || req.readableEnded
  if (alreadyParsed) {
    return req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {}
  }

  const raw = await readRawBody(req, MAX_JSON_BODY)
  if (raw === null) throw new StoreError('invalid_body', 413, 'Body is too large')
  if (raw.length === 0) return {}

  try {
    const parsed = JSON.parse(raw.toString('utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch {
    // fall through
  }
  throw new StoreError('invalid_body', 400, 'Invalid JSON body')
}
