import type { InsertPosition } from '../shared/constants'

type Placement = 'before' | 'after' | 'prepend' | 'append'

// Insertion points, by order of preference. Checked against the PeerTube 7.x and 9.0 watch pages.
const CANDIDATES: Record<InsertPosition, [ Placement, string ][]> = {
  'before-player': [
    [ 'before', '#video-wrapper' ],
    [ 'before', '#videojs-wrapper' ],
    [ 'prepend', '.player-margin-content' ]
  ],
  'before-description': [
    [ 'before', 'my-video-description' ],
    [ 'after', '.video-info-first-row' ],
    [ 'before', 'my-video-attributes' ]
  ],
  'after-description': [
    [ 'after', 'my-video-description' ],
    [ 'before', 'my-video-attributes' ],
    [ 'after', '.video-info-first-row' ]
  ],
  'after-comments': [
    [ 'after', 'my-video-comments' ]
  ]
}

const FALLBACK: [ Placement, string ][] = [
  [ 'append', '.video-info' ],
  [ 'append', '.root' ]
]

function findInWatchPage (selector: string): Element | null {
  const root = document.querySelector('my-video-watch')
  if (!root) return null

  // Skip the recommended videos: their miniatures also contain a .video-info element
  for (const el of Array.from(root.querySelectorAll(selector))) {
    if (!el.closest('my-recommended-videos, my-video-miniature')) return el
  }
  return null
}

function tryInsert (node: Node, candidates: [ Placement, string ][]): boolean {
  for (const [ placement, selector ] of candidates) {
    const target = findInWatchPage(selector)
    if (!target) continue

    if (placement === 'prepend' || placement === 'append') {
      target[placement](node)
      return true
    }
    if (!target.parentNode) continue

    target.parentNode.insertBefore(node, placement === 'before' ? target : target.nextSibling)
    return true
  }
  return false
}

export function hasPreferredAnchor (position: InsertPosition): boolean {
  return CANDIDATES[position].some(([ , selector ]) => findInWatchPage(selector) !== null)
}

export function insertAt (node: Node, position: InsertPosition): boolean {
  return tryInsert(node, CANDIDATES[position]) || tryInsert(node, FALLBACK)
}

/** Resolves when every position has an insertion point, or after `timeoutMs`. */
export function waitForAnchors (positions: InsertPosition[], timeoutMs: number): Promise<void> {
  const ready = () => positions.every(hasPreferredAnchor)
  if (ready()) return Promise.resolve()

  return new Promise(resolve => {
    const observer = new MutationObserver(() => {
      if (!ready()) return
      finish()
    })
    const timer = window.setTimeout(() => finish(), timeoutMs)

    function finish () {
      observer.disconnect()
      window.clearTimeout(timer)
      resolve()
    }

    observer.observe(document.body, { childList: true, subtree: true })
  })
}
