import type { RegisterClientOptions } from '@peertube/peertube-types/client'
import {
  DEFAULT_ROTATION_INTERVAL_SECONDS,
  type InsertPosition,
  MAX_ROTATION_INTERVAL_SECONDS,
  MIN_ROTATION_INTERVAL_SECONDS,
  type PublicImage,
  ROUTE,
  type RotationMode,
  SETTING,
  normalizeLink,
  toBoolean,
  toInsertPosition,
  toNumberInRange
} from '../shared/constants'
import { renderMessage } from './markdown'
import { insertAt, waitForAnchors } from './placement'

const GROUP_ATTRIBUTE = 'data-admin-message-group'
const MESSAGE_STYLES = [ 'info', 'warning', 'success', 'error', 'default', 'transparent' ]
const FONT_SIZES = [ 'normal', 'large', 'extra-large' ]
const ANCHOR_TIMEOUT_MS = 8000

interface Block {
  kind: 'message' | 'images'
  position: InsertPosition
  element: HTMLElement
}

export function register ({ registerHook, peertubeHelpers }: RegisterClientOptions) {
  let renderId = 0
  let stopRotation: (() => void) | undefined

  registerHook({
    target: 'action:video-watch.video.loaded',
    handler: (params: { video?: { isLive?: boolean } } | undefined) => {
      render(!!params?.video?.isLive)
        .catch(err => console.error('[admin-message] Cannot display the message', err))
    }
  })

  async function render (isLive: boolean) {
    const id = ++renderId
    clear()

    const settings = await peertubeHelpers.getSettings()
    const showOnPage = isLive
      ? toBoolean(settings[SETTING.showOnLive], true)
      : toBoolean(settings[SETTING.showOnVideo], true)
    if (!showOnPage) return

    const blocks: Block[] = []

    const message = buildMessage(settings)
    if (message) blocks.push(message)

    const images = await buildImages(settings)
    if (id !== renderId) {
      images?.stop()
      return
    }
    if (images) blocks.push(images.block)

    if (blocks.length === 0) return

    await waitForAnchors(blocks.map(b => b.position), ANCHOR_TIMEOUT_MS)
    if (id !== renderId) {
      images?.stop()
      return
    }

    const order = settings[SETTING.samePositionOrder] === 'message-first'
      ? [ 'message', 'images' ]
      : [ 'images', 'message' ]

    // Blocks sharing a position are grouped in one container, in the configured order
    const byPosition = new Map<InsertPosition, Block[]>()
    for (const block of blocks) {
      byPosition.set(block.position, [ ...(byPosition.get(block.position) ?? []), block ])
    }

    for (const [ position, group ] of byPosition) {
      const container = document.createElement('div')
      container.className = `admin-message-group admin-message-group-${position}`
      container.setAttribute(GROUP_ATTRIBUTE, position)

      group.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
      for (const block of group) container.appendChild(block.element)

      if (!insertAt(container, position)) {
        console.warn('[admin-message] No insertion point found for', position)
      }
    }

    stopRotation = images?.stop
  }

  function clear () {
    stopRotation?.()
    stopRotation = undefined
    document.querySelectorAll(`[${GROUP_ATTRIBUTE}]`).forEach(el => el.remove())
  }

  // ---------------------------------------------------------------- Message

  function buildMessage (settings: Record<string, unknown>): Block | null {
    if (!toBoolean(settings[SETTING.messageEnabled], true)) return null

    const content = settings[SETTING.messageContent]
    if (typeof content !== 'string' || content.trim() === '') return null

    const style = MESSAGE_STYLES.includes(String(settings[SETTING.messageStyle]))
      ? String(settings[SETTING.messageStyle])
      : 'info'
    const fontSize = FONT_SIZES.includes(String(settings[SETTING.messageFontSize]))
      ? String(settings[SETTING.messageFontSize])
      : 'normal'

    const element = document.createElement('div')
    element.id = 'admin-message-container'
    element.className = `admin-message admin-message-${style} admin-message-size-${fontSize}`
    element.innerHTML = renderMessage(content) // sanitized by DOMPurify

    return {
      kind: 'message',
      position: toInsertPosition(settings[SETTING.messagePosition], 'after-description'),
      element
    }
  }

  // ---------------------------------------------------------------- Images

  async function buildImages (settings: Record<string, unknown>) {
    if (!toBoolean(settings[SETTING.imagesEnabled], false)) return null

    let images: PublicImage[]
    try {
      const res = await fetch(peertubeHelpers.getBaseRouterRoute().replace(/\/$/, '') + ROUTE.publicList)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      images = ((await res.json()) as { images?: PublicImage[] }).images ?? []
    } catch (err) {
      console.error('[admin-message] Cannot load the images', err)
      return null
    }
    if (images.length === 0) return null

    const mode: RotationMode = settings[SETTING.imagesRotationMode] === 'random' ? 'random' : 'interval'
    const intervalSeconds = toNumberInRange(
      settings[SETTING.imagesRotationInterval],
      DEFAULT_ROTATION_INTERVAL_SECONDS,
      MIN_ROTATION_INTERVAL_SECONDS,
      MAX_ROTATION_INTERVAL_SECONDS
    )

    const showcase = buildShowcase(images, mode, intervalSeconds)

    return {
      block: {
        kind: 'images' as const,
        position: toInsertPosition(settings[SETTING.imagesPosition], 'before-description'),
        element: showcase.element
      },
      stop: showcase.stop
    }
  }

  function buildShowcase (images: PublicImage[], mode: RotationMode, intervalSeconds: number) {
    const fileBase = peertubeHelpers.getBaseRouterRoute().replace(/\/$/, '') + ROUTE.publicFile + '/'

    const element = document.createElement('div')
    element.className = 'admin-message-showcase'

    let current = Math.floor(Math.random() * images.length)

    // Random mode, or a single image: show one image, no rotation
    if (mode === 'random' || images.length === 1) {
      element.appendChild(buildItem(images[current], fileBase, true))
      return { element, stop: () => undefined }
    }

    const items = images.map((image, index) => {
      const item = buildItem(image, fileBase, index === current)
      element.appendChild(item)
      return item
    })

    const dots = document.createElement('div')
    dots.className = 'admin-message-showcase-dots'
    const dotButtons = images.map((image, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'admin-message-showcase-dot'
      button.setAttribute('aria-label', image.alt ? image.alt : `${index + 1} / ${images.length}`)
      button.addEventListener('click', () => {
        show(index)
        restart()
      })
      dots.appendChild(button)
      return button
    })
    element.appendChild(dots)

    function show (index: number) {
      current = index
      items.forEach((item, i) => setActive(item, i === index))
      dotButtons.forEach((button, i) => button.setAttribute('aria-current', String(i === index)))
    }
    show(current)

    let timer: number | undefined
    let paused = false

    const tick = () => {
      if (!element.isConnected) return stop()
      if (paused || document.hidden) return
      show((current + 1) % items.length)
    }

    function restart () {
      if (timer !== undefined) window.clearInterval(timer)
      timer = window.setInterval(tick, intervalSeconds * 1000)
    }

    function stop () {
      if (timer !== undefined) window.clearInterval(timer)
      timer = undefined
    }

    // Pause while the visitor interacts with the images
    element.addEventListener('mouseenter', () => { paused = true })
    element.addEventListener('mouseleave', () => { paused = false })
    element.addEventListener('focusin', () => { paused = true })
    element.addEventListener('focusout', () => { paused = false })

    restart()
    return { element, stop }
  }

  function buildItem (image: PublicImage, fileBase: string, active: boolean): HTMLElement {
    const img = document.createElement('img')
    img.className = 'admin-message-showcase-image'
    img.src = fileBase + encodeURIComponent(image.file)
    img.alt = image.alt
    img.decoding = 'async'

    const link = normalizeLink(image.link)
    let item: HTMLElement

    if (link) {
      const a = document.createElement('a')
      a.href = link
      a.target = '_blank'
      a.rel = 'noopener sponsored'
      a.appendChild(img)
      item = a
    } else {
      item = document.createElement('div')
      item.appendChild(img)
    }

    item.classList.add('admin-message-showcase-item')
    setActive(item, active)
    return item
  }

  function setActive (item: HTMLElement, active: boolean) {
    item.classList.toggle('admin-message-showcase-item-active', active)
    if (active) {
      item.removeAttribute('aria-hidden')
      item.removeAttribute('tabindex')
    } else {
      item.setAttribute('aria-hidden', 'true')
      if (item.tagName === 'A') item.setAttribute('tabindex', '-1')
    }
  }
}
