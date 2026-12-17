// Integration tests of the server bundle (dist/server/main.js), mounted on Express as PeerTube does.
// Run `npm run build` first.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

const require = createRequire(import.meta.url)
const express = require('express')
const plugin = require('../dist/server/main.js')

const PNG = Buffer.concat([ Buffer.from([ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ]), Buffer.alloc(200, 1) ])
const GIF = Buffer.concat([ Buffer.from('GIF89a', 'latin1'), Buffer.alloc(150 * 1024, 2) ])
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
const ORPHAN = '00000000-0000-4000-8000-000000000000.png'

let server, baseUrl, dataDir, imagesDir
const settings = { 'enable-banner': true, 'banner-max-size-mb': '1' }
const storage = new Map()
const registered = []

async function call (method, path, { token, json, body } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (json !== undefined) headers['Content-Type'] = 'application/json'
  if (body !== undefined) headers['Content-Type'] = 'application/octet-stream'

  const res = await fetch(baseUrl + path, { method, headers, body: json !== undefined ? JSON.stringify(json) : body })
  const text = await res.text()
  let data
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data, headers: res.headers }
}

async function upload (buffer, { chunkSize = 64 * 1024, link = '', alt = '', replaceId } = {}) {
  const created = await call('POST', '/admin/media/uploads', { token: 'admin' })
  assert.equal(created.status, 200)
  const { uploadId } = created.data

  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    const res = await call('PUT', `/admin/media/uploads/${uploadId}?offset=${offset}`, { token: 'admin', body: buffer.subarray(offset, offset + chunkSize) })
    if (res.status !== 200) return res
  }
  return call('POST', `/admin/media/uploads/${uploadId}/finish`, { token: 'admin', json: { link, alt, replaceId } })
}

const storedFiles = async () => (await readdir(imagesDir)).filter(f => f !== 'uploads').sort()
const uploadFiles = async () => readdir(join(imagesDir, 'uploads'))

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'admin-message-test-'))
  imagesDir = join(dataDir, 'images')

  // An orphan file from an interrupted operation, old enough to be cleaned up at startup
  await (await import('node:fs/promises')).mkdir(join(imagesDir, 'uploads'), { recursive: true })
  await writeFile(join(imagesDir, ORPHAN), PNG)
  const old = new Date(Date.now() - 60 * 60 * 1000)
  await utimes(join(imagesDir, ORPHAN), old, old)

  const router = express.Router()
  const silent = { info () {}, warn () {}, error (...args) { console.error(...args) }, debug () {} }

  await plugin.register({
    registerSetting: s => registered.push(s),
    getRouter: () => router,
    settingsManager: {
      getSetting: async name => settings[name],
      getSettings: async names => Object.fromEntries(names.map(n => [ n, settings[n] ]))
    },
    storageManager: {
      getData: async key => storage.has(key) ? JSON.parse(storage.get(key)) : undefined,
      storeData: async (key, value) => { storage.set(key, JSON.stringify(value)) }
    },
    peertubeHelpers: {
      logger: silent,
      plugin: { getDataDirectoryPath: () => dataDir },
      server: { getProcessRole: () => 'primary' },
      user: {
        getAuthUser: async res => {
          const auth = res.req.headers.authorization
          if (auth === 'Bearer admin') return { id: 1, role: 0 }
          if (auth === 'Bearer moderator') return { id: 2, role: 1 }
          return undefined
        }
      }
    }
  })

  const app = express()
  app.use(express.json()) // PeerTube parses JSON bodies before plugin routes
  app.use('/plugins/admin-message/router', router)

  await new Promise(resolve => { server = app.listen(0, resolve) })
  baseUrl = `http://127.0.0.1:${server.address().port}/plugins/admin-message/router`

  await new Promise(resolve => setTimeout(resolve, 100)) // startup cleanup runs in the background
})

after(async () => {
  server?.close()
  await rm(dataDir, { recursive: true, force: true })
})

describe('registration', () => {
  it('registers every setting as public and keeps the v1 names', () => {
    const names = registered.map(s => s.name)
    for (const name of [ 'enable-admin-message', 'admin-message-content', 'message-style', 'font-size', 'insert-position',
      'show-on-video-pages', 'show-on-live-pages', 'enable-banner', 'banner-insert-position', 'banner-rotation-mode',
      'banner-rotation-interval', 'banner-max-size-mb', 'same-position-order', 'banner-size', 'banner-width',
      'banner-align', 'banner-border-width', 'banner-border-color', 'banner-border-radius' ]) {
      assert.ok(names.includes(name), name)
    }
    assert.ok(registered.every(s => s.private === false))
    assert.ok(registered.find(s => s.name === 'insert-position').options.some(o => o.value === 'before-player'))
    const imagePositions = registered.find(s => s.name === 'banner-insert-position').options.map(o => o.value)
    assert.ok(imagePositions.includes('inside-message-top') && imagePositions.includes('inside-message-bottom'))
  })

  it('deletes unreferenced old files at startup', async () => {
    assert.deepEqual(await storedFiles(), [])
  })
})

describe('access control', () => {
  for (const [ method, path ] of [
    [ 'GET', '/admin/media' ], [ 'POST', '/admin/media/uploads' ], [ 'DELETE', '/admin/media' ],
    [ 'PUT', '/admin/media/order' ], [ 'DELETE', '/admin/media/00000000-0000-4000-8000-000000000000' ]
  ]) {
    it(`${method} ${path} requires an administrator`, async () => {
      assert.equal((await call(method, path)).status, 401)
      assert.equal((await call(method, path, { token: 'moderator' })).status, 403)
    })
  }
})

describe('images', () => {
  let first, second

  it('uploads an image in chunks', async () => {
    const res = await upload(PNG, { chunkSize: 50, link: 'https://example.com/a', alt: 'First' })
    assert.equal(res.status, 200, JSON.stringify(res.data))
    first = res.data.image
    assert.equal(first.mimeType, 'image/png')
    assert.equal(first.size, PNG.length)
    assert.match(first.file, /^[0-9a-f-]{36}\.png$/)
    assert.deepEqual(await storedFiles(), [ first.file ])
    assert.deepEqual(await uploadFiles(), [])
  })

  it('serves the file with safe headers', async () => {
    const res = await fetch(`${baseUrl}/media/file/${first.file}`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'image/png')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.match(res.headers.get('cache-control'), /immutable/)
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(PNG))
  })

  it('refuses path traversal and unknown files', async () => {
    for (const file of [ '..%2F..%2Fetc%2Fpasswd', '..', ORPHAN, 'x.svg' ]) {
      assert.equal((await call('GET', `/media/file/${file}`)).status, 404, file)
    }
  })

  it('lists public images only when enabled', async () => {
    let res = await call('GET', '/media/list')
    assert.deepEqual(res.data.images, [ { id: first.id, file: first.file, link: 'https://example.com/a', alt: 'First' } ])

    settings['enable-banner'] = false
    res = await call('GET', '/media/list')
    assert.deepEqual(res.data.images, [])
    settings['enable-banner'] = true
  })

  it('rejects files that are not PNG, JPEG, GIF or WebP (SVG included)', async () => {
    const res = await upload(SVG)
    assert.equal(res.status, 415)
    assert.equal(res.data.error, 'unsupported_type')
    assert.deepEqual(await uploadFiles(), [])
  })

  it('rejects files larger than the configured maximum', async () => {
    settings['banner-max-size-mb'] = '0.1'
    const res = await upload(GIF)
    assert.equal(res.status, 413)
    assert.equal(res.data.error, 'file_too_large')
    assert.deepEqual(await uploadFiles(), [])
    settings['banner-max-size-mb'] = '1'
  })

  it('rejects chunks sent at the wrong offset', async () => {
    const { data } = await call('POST', '/admin/media/uploads', { token: 'admin' })
    const res = await call('PUT', `/admin/media/uploads/${data.uploadId}?offset=10`, { token: 'admin', body: PNG })
    assert.equal(res.status, 409)
    assert.equal((await call('DELETE', `/admin/media/uploads/${data.uploadId}`, { token: 'admin' })).status, 204)
    assert.deepEqual(await uploadFiles(), [])
  })

  it('rejects dangerous links', async () => {
    for (const link of [ 'javascript:alert(1)', 'data:text/html,x', '//evil.example', 'https://user:pass@example.com' ]) {
      const res = await call('PUT', `/admin/media/${first.id}`, { token: 'admin', json: { link, alt: '' } })
      assert.equal(res.status, 400, link)
      assert.equal(res.data.error, 'invalid_link')
    }
  })

  it('updates the link and the alternative text', async () => {
    const res = await call('PUT', `/admin/media/${first.id}`, { token: 'admin', json: { link: '/about', alt: 'About us' } })
    assert.equal(res.status, 200)
    assert.equal(res.data.image.link, '/about')
    assert.equal(res.data.image.alt, 'About us')
  })

  it('replaces an image and deletes the previous file', async () => {
    const gif = GIF.subarray(0, 2000)
    const res = await upload(gif, { replaceId: first.id, link: '/about', alt: 'About us' })
    assert.equal(res.status, 200, JSON.stringify(res.data))

    const replaced = res.data.image
    assert.equal(replaced.id, first.id)
    assert.equal(replaced.mimeType, 'image/gif')
    assert.notEqual(replaced.file, first.file)
    assert.deepEqual(await storedFiles(), [ replaced.file ])
    first = replaced
  })

  it('reorders images', async () => {
    second = (await upload(PNG, { alt: 'Second' })).data.image

    let res = await call('PUT', '/admin/media/order', { token: 'admin', json: { ids: [ second.id, first.id ] } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.data.images.map(i => i.id), [ second.id, first.id ])

    res = await call('PUT', '/admin/media/order', { token: 'admin', json: { ids: [ second.id ] } })
    assert.equal(res.status, 400)
  })

  it('deletes one image and its file', async () => {
    assert.equal((await call('DELETE', `/admin/media/${second.id}`, { token: 'admin' })).status, 204)
    assert.deepEqual(await storedFiles(), [ first.file ])
    assert.equal((await call('DELETE', `/admin/media/${second.id}`, { token: 'admin' })).status, 404)
  })

  it('limits the number of images', async () => {
    for (let i = 1; i < 20; i++) assert.equal((await upload(PNG)).status, 200)
    const res = await upload(PNG)
    assert.equal(res.status, 409)
    assert.equal(res.data.error, 'too_many_images')
    assert.equal((await storedFiles()).length, 20)
  })

  it('deletes every image and file', async () => {
    assert.equal((await call('DELETE', '/admin/media', { token: 'admin' })).status, 204)
    assert.deepEqual(await storedFiles(), [])
    assert.deepEqual((await call('GET', '/admin/media', { token: 'admin' })).data.images, [])
    assert.ok((await stat(join(imagesDir, 'uploads'))).isDirectory())
  })
})

describe('translations', () => {
  it('translates every setting label, description and option into Japanese', async () => {
    const ja = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../languages/ja.json', import.meta.url), 'utf8'))
    const strings = registered.flatMap(s => [ s.label, s.descriptionHTML, ...(s.options ?? []).map(o => o.label) ]).filter(Boolean)
    for (const s of strings) assert.ok(ja[s], `missing translation: ${s}`)
  })

  it('translates every string of the image management page into Japanese', async () => {
    const { readFile } = await import('node:fs/promises')
    const ja = JSON.parse(await readFile(new URL('../languages/ja.json', import.meta.url), 'utf8'))
    const source = await readFile(new URL('../src/client/image-manager.ts', import.meta.url), 'utf8')
    const block = source.match(/const STRINGS = \[([\s\S]*?)\] as const/)[1]
    const strings = [ ...block.matchAll(/'((?:[^'\\]|\\.)*)'/g) ].map(m => m[1].replace(/\\'/g, "'"))
    assert.ok(strings.length > 30)
    for (const s of strings) assert.ok(ja[s], `missing translation: ${s}`)
  })
})
