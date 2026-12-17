import type { RegisterClientOptions } from '@peertube/peertube-types/client'
import { CLIENT_ROUTE } from '../shared/constants'
import { mountImageManager } from './image-manager'

export function register ({ registerClientRoute, peertubeHelpers }: RegisterClientOptions) {
  // Available at /p/admin-message/images. The server checks the administrator role on every request.
  registerClientRoute({
    route: CLIENT_ROUTE,
    title: 'Admin message: images',
    onMount: ({ rootEl }) => {
      mountImageManager(rootEl, peertubeHelpers)
        .catch(err => console.error('[admin-message] Cannot display the image management page', err))
    }
  })
}
