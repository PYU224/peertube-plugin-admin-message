import type { RegisterClientHelpers } from '@peertube/peertube-types/client'
import {
  ALLOWED_IMAGE_TYPES,
  type AdminImage,
  type ApiErrorCode,
  MAX_ALT_LENGTH,
  MAX_IMAGES,
  MAX_LINK_LENGTH,
  ROUTE,
  UPLOAD_CHUNK_SIZE
} from '../shared/constants'

// English source strings, translated with languages/*.json
const STRINGS = [
  'Image banner',
  'Upload the images (PNG, JPEG, GIF or WebP) shown on video and live pages. One image is displayed at a time; position and rotation are set in the plugin settings.',
  'Enable "Show the image banner" in the plugin settings to display the images.',
  'Only administrators can manage these images.',
  'Add an image',
  'Image file',
  'Link (optional)',
  'Alternative text (recommended)',
  'Describe the image for visitors who cannot see it.',
  'Upload',
  'Uploading… {percent}%',
  'Maximum size: {size}',
  'Registered images ({count} / {max})',
  'No image yet.',
  'Save',
  'Replace image',
  'Move up',
  'Move down',
  'Delete',
  'Delete all images',
  'Delete this image? Its file will be removed from the server.',
  'Delete all images? Every file will be removed from the server.',
  'Saved',
  'Image uploaded',
  'Image replaced. The previous file was deleted.',
  'Image deleted',
  'All images deleted',
  'Choose a file first.',
  'Type',
  'Size',
  'Updated',
  'You must be logged in as an administrator.',
  'Only PNG, JPEG, GIF and WebP images are accepted.',
  'The file is too large.',
  'The link must start with http://, https:// or /.',
  'The alternative text is too long.',
  'At most {max} images can be registered.',
  'The image was not found. Reload the page.',
  'An error occurred. Please try again.'
] as const
type StringKey = typeof STRINGS[number]

class ApiFailure extends Error {
  constructor (readonly code: ApiErrorCode, readonly status: number, message: string) {
    super(message)
  }
}

export async function mountImageManager (root: HTMLElement, helpers: RegisterClientHelpers) {
  const translations = new Map<string, string>()
  await Promise.all(STRINGS.map(async s => translations.set(s, await helpers.translate(s).catch(() => s))))

  const t = (key: StringKey, vars: Record<string, string | number> = {}) => {
    let value = translations.get(key) || key
    for (const [ name, v ] of Object.entries(vars)) value = value.replace(`{${name}}`, String(v))
    return value
  }

  const base = helpers.getBaseRouterRoute().replace(/\/$/, '')
  const fileBase = base + ROUTE.publicFile + '/'

  root.replaceChildren()
  const page = el('div', { className: 'admin-message-manager margin-content' })
  root.appendChild(page)

  page.appendChild(el('h1', { textContent: t('Image banner') }))

  const user = helpers.isLoggedIn() ? helpers.getUser() : undefined
  if (user?.role?.id !== 0) {
    page.appendChild(el('p', { className: 'admin-message-manager-warning', textContent: t('Only administrators can manage these images.') }))
    return
  }

  page.appendChild(el('p', { textContent: t('Upload the images (PNG, JPEG, GIF or WebP) shown on video and live pages. One image is displayed at a time; position and rotation are set in the plugin settings.') }))
  page.appendChild(el('p', { className: 'admin-message-manager-hint', textContent: t('Enable "Show the image banner" in the plugin settings to display the images.') }))

  // ---------------------------------------------------------------- API

  async function request<T> (method: string, path: string, options: { json?: unknown, body?: Blob } = {}): Promise<T> {
    const headers: Record<string, string> = { ...(helpers.getAuthHeader() ?? {}) }
    let body: BodyInit | undefined

    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.json)
    } else if (options.body) {
      headers['Content-Type'] = 'application/octet-stream'
      body = options.body
    }

    const res = await fetch(base + path, { method, headers, body })
    if (res.status === 204) return undefined as T

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new ApiFailure(data.error ?? 'internal', res.status, data.message ?? `HTTP ${res.status}`)
    }
    return data as T
  }

  async function upload (file: File, meta: { link: string, alt: string, replaceId?: string }, onProgress: (ratio: number) => void) {
    const { uploadId, chunkSize } = await request<{ uploadId: string, chunkSize: number }>('POST', ROUTE.adminUploads)
    const size = chunkSize > 0 ? chunkSize : UPLOAD_CHUNK_SIZE
    const uploadPath = ROUTE.adminUploadItem.replace(':uploadId', uploadId)

    try {
      for (let offset = 0; offset < file.size; offset += size) {
        await request('PUT', `${uploadPath}?offset=${offset}`, { body: file.slice(offset, offset + size) })
        onProgress(Math.min(1, (offset + size) / file.size))
      }
      return await request<{ image: AdminImage }>('POST', ROUTE.adminUploadFinish.replace(':uploadId', uploadId), { json: meta })
    } catch (err) {
      request('DELETE', uploadPath).catch(() => undefined)
      throw err
    }
  }

  function errorText (err: unknown) {
    if (!(err instanceof ApiFailure)) return t('An error occurred. Please try again.')

    switch (err.code) {
      case 'not_authenticated':
      case 'forbidden': return t('You must be logged in as an administrator.')
      case 'unsupported_type':
      case 'empty_file': return t('Only PNG, JPEG, GIF and WebP images are accepted.')
      case 'file_too_large':
      case 'chunk_too_large': return t('The file is too large.')
      case 'invalid_link': return t('The link must start with http://, https:// or /.')
      case 'invalid_alt': return t('The alternative text is too long.')
      case 'too_many_images': return t('At most {max} images can be registered.', { max: MAX_IMAGES })
      case 'not_found': return t('The image was not found. Reload the page.')
      default: return t('An error occurred. Please try again.')
    }
  }

  const notifyError = (err: unknown) => {
    console.error('[admin-message]', err)
    helpers.notifier.error(errorText(err))
  }

  // ---------------------------------------------------------------- State

  let images: AdminImage[] = []
  let maxSize = 0
  let busy = false

  async function run (action: () => Promise<void>) {
    if (busy) return
    busy = true
    page.classList.add('admin-message-manager-busy')
    try {
      await action()
    } catch (err) {
      notifyError(err)
    } finally {
      busy = false
      page.classList.remove('admin-message-manager-busy')
    }
  }

  async function reload () {
    const data = await request<{ images: AdminImage[], maxSize: number }>('GET', ROUTE.adminList)
    images = data.images
    maxSize = data.maxSize
    renderList()
    maxSizeLabel.textContent = t('Maximum size: {size}', { size: formatSize(maxSize) })
  }

  function checkFile (file: File) {
    if (file.type && !(file.type in ALLOWED_IMAGE_TYPES)) throw new ApiFailure('unsupported_type', 415, file.type)
    if (maxSize && file.size > maxSize) throw new ApiFailure('file_too_large', 413, String(file.size))
  }

  // ---------------------------------------------------------------- Add form

  const accept = Object.keys(ALLOWED_IMAGE_TYPES).join(',')

  const addSection = el('section', { className: 'admin-message-manager-section' })
  addSection.appendChild(el('h2', { textContent: t('Add an image') }))

  const fileInput = el('input', { type: 'file', accept, id: 'admin-message-file' })
  const preview = el('img', { className: 'admin-message-manager-preview', alt: '' })
  preview.hidden = true
  const maxSizeLabel = el('p', { className: 'admin-message-manager-hint' })
  const linkInput = el('input', { type: 'url', className: 'form-control', id: 'admin-message-link', maxLength: MAX_LINK_LENGTH, placeholder: 'https://example.com/' })
  const altInput = el('input', { type: 'text', className: 'form-control', id: 'admin-message-alt', maxLength: MAX_ALT_LENGTH })
  const uploadButton = el('button', { type: 'button', className: 'peertube-button primary-button', textContent: t('Upload') })
  const progress = el('span', { className: 'admin-message-manager-progress' })

  let previewUrl: string | undefined
  fileInput.addEventListener('change', () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    const file = fileInput.files?.[0]
    previewUrl = file ? URL.createObjectURL(file) : undefined
    preview.hidden = !previewUrl
    if (previewUrl) preview.src = previewUrl
  })

  addSection.append(
    field(t('Image file'), fileInput, 'admin-message-file'),
    preview,
    maxSizeLabel,
    field(t('Link (optional)'), linkInput, 'admin-message-link'),
    field(t('Alternative text (recommended)'), altInput, 'admin-message-alt', t('Describe the image for visitors who cannot see it.')),
    el('div', { className: 'admin-message-manager-actions' }, [ uploadButton, progress ])
  )
  page.appendChild(addSection)

  uploadButton.addEventListener('click', () => run(async () => {
    const file = fileInput.files?.[0]
    if (!file) {
      helpers.notifier.error(t('Choose a file first.'))
      return
    }
    checkFile(file)

    try {
      await upload(file, { link: linkInput.value, alt: altInput.value }, ratio => {
        progress.textContent = t('Uploading… {percent}%', { percent: Math.round(ratio * 100) })
      })
    } finally {
      progress.textContent = ''
    }

    fileInput.value = ''
    linkInput.value = ''
    altInput.value = ''
    fileInput.dispatchEvent(new Event('change'))
    helpers.notifier.success(t('Image uploaded'))
    await reload()
  }))

  // ---------------------------------------------------------------- List

  const listSection = el('section', { className: 'admin-message-manager-section' })
  const listTitle = el('h2')
  const list = el('div', { className: 'admin-message-manager-list' })
  const deleteAllButton = el('button', { type: 'button', className: 'peertube-button danger-button admin-message-manager-danger', textContent: t('Delete all images') })
  listSection.append(listTitle, list, el('div', { className: 'admin-message-manager-actions' }, [ deleteAllButton ]))
  page.appendChild(listSection)

  deleteAllButton.addEventListener('click', () => {
    if (!window.confirm(t('Delete all images? Every file will be removed from the server.'))) return
    run(async () => {
      await request('DELETE', ROUTE.adminList)
      helpers.notifier.success(t('All images deleted'))
      await reload()
    })
  })

  function renderList () {
    listTitle.textContent = t('Registered images ({count} / {max})', { count: images.length, max: MAX_IMAGES })
    deleteAllButton.hidden = images.length === 0
    uploadButton.disabled = images.length >= MAX_IMAGES

    list.replaceChildren()
    if (images.length === 0) {
      list.appendChild(el('p', { className: 'admin-message-manager-hint', textContent: t('No image yet.') }))
      return
    }

    images.forEach((image, index) => list.appendChild(renderItem(image, index)))
  }

  function renderItem (image: AdminImage, index: number) {
    const item = el('div', { className: 'admin-message-manager-item' })
    const idPrefix = `admin-message-item-${image.id}`

    const thumb = el('img', { className: 'admin-message-manager-thumb', src: fileBase + encodeURIComponent(image.file), alt: image.alt })

    const linkInput = el('input', { type: 'url', className: 'form-control', id: `${idPrefix}-link`, maxLength: MAX_LINK_LENGTH, value: image.link, placeholder: 'https://example.com/' })
    const altInput = el('input', { type: 'text', className: 'form-control', id: `${idPrefix}-alt`, maxLength: MAX_ALT_LENGTH, value: image.alt })

    const meta = el('p', {
      className: 'admin-message-manager-hint',
      textContent: `${t('Type')}: ${image.mimeType} · ${t('Size')}: ${formatSize(image.size)} · ${t('Updated')}: ${new Date(image.updatedAt).toLocaleString()}`
    })

    const saveButton = button(t('Save'), 'primary-button', () => run(async () => {
      await request('PUT', ROUTE.adminItem.replace(':id', image.id), { json: { link: linkInput.value, alt: altInput.value } })
      helpers.notifier.success(t('Saved'))
      await reload()
    }))

    const replaceInput = el('input', { type: 'file', accept })
    replaceInput.hidden = true
    replaceInput.addEventListener('change', () => run(async () => {
      const file = replaceInput.files?.[0]
      if (!file) return
      checkFile(file)
      await upload(file, { link: linkInput.value, alt: altInput.value, replaceId: image.id }, () => undefined)
      helpers.notifier.success(t('Image replaced. The previous file was deleted.'))
      await reload()
    }))
    const replaceButton = button(t('Replace image'), 'secondary-button', () => replaceInput.click())

    const move = (delta: number) => run(async () => {
      const ids = images.map(i => i.id)
      const [ moved ] = ids.splice(index, 1)
      ids.splice(index + delta, 0, moved)
      await request('PUT', ROUTE.adminOrder, { json: { ids } })
      await reload()
    })
    const upButton = button(t('Move up'), 'secondary-button', () => move(-1))
    upButton.disabled = index === 0
    const downButton = button(t('Move down'), 'secondary-button', () => move(1))
    downButton.disabled = index === images.length - 1

    const deleteButton = button(t('Delete'), 'danger-button admin-message-manager-danger', () => {
      if (!window.confirm(t('Delete this image? Its file will be removed from the server.'))) return
      run(async () => {
        await request('DELETE', ROUTE.adminItem.replace(':id', image.id))
        helpers.notifier.success(t('Image deleted'))
        await reload()
      })
    })

    item.append(
      el('div', { className: 'admin-message-manager-item-preview' }, [ thumb ]),
      el('div', { className: 'admin-message-manager-item-body' }, [
        field(t('Link (optional)'), linkInput, `${idPrefix}-link`),
        field(t('Alternative text (recommended)'), altInput, `${idPrefix}-alt`),
        meta,
        el('div', { className: 'admin-message-manager-actions' }, [ saveButton, replaceButton, replaceInput, upButton, downButton, deleteButton ])
      ])
    )
    return item
  }

  await run(reload)
}

// ---------------------------------------------------------------- DOM helpers

function el<K extends keyof HTMLElementTagNameMap> (
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: Node[] = []
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  Object.assign(element, props)
  element.append(...children)
  return element
}

function field (label: string, input: HTMLElement, id: string, description?: string) {
  const wrapper = el('div', { className: 'admin-message-manager-field' })
  wrapper.appendChild(el('label', { htmlFor: id, textContent: label }))
  wrapper.appendChild(input)
  if (description) wrapper.appendChild(el('div', { className: 'admin-message-manager-hint', textContent: description }))
  return wrapper
}

function button (label: string, variant: string, onClick: () => void) {
  const b = el('button', { type: 'button', className: `peertube-button ${variant}`, textContent: label })
  b.addEventListener('click', onClick)
  return b
}

function formatSize (bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}
