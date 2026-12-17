import DOMPurify from 'dompurify'
import MarkdownIt from 'markdown-it'

const md = new MarkdownIt({
  html: true, // raw HTML is allowed here and sanitized below
  linkify: true,
  breaks: true
})

const purify = DOMPurify(window)

const SAFE_HREF = /^(https?:|mailto:|#|\/(?![/\\]))/i
const SAFE_SRC = /^(https?:|\/(?![/\\]))/i

purify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A') {
    const href = node.getAttribute('href')
    if (href !== null && !SAFE_HREF.test(href.trim())) node.removeAttribute('href')

    if (node.hasAttribute('href') && !href?.startsWith('#')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  }

  if (node.tagName === 'IMG') {
    const src = node.getAttribute('src')
    if (src !== null && !SAFE_SRC.test(src.trim())) node.removeAttribute('src')
    node.setAttribute('loading', 'lazy')
  }
})

const cache = new Map<string, string>()

/** Converts the administrator's Markdown/HTML to sanitized HTML. */
export function renderMessage (source: string): string {
  const cached = cache.get(source)
  if (cached !== undefined) return cached

  const html = purify.sanitize(md.render(source), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [ 'style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'iframe', 'frame', 'object', 'embed', 'base', 'link', 'meta' ],
    FORBID_ATTR: [ 'srcset', 'formaction' ]
  })

  cache.set(source, html)
  return html
}
