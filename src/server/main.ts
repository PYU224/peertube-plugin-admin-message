import type { RegisterServerOptions } from '@peertube/peertube-types'
import { ImageStore } from './image-store'
import { registerRoutes } from './routes'
import { registerSettings } from './settings'

export async function register (options: RegisterServerOptions) {
  const { peertubeHelpers, storageManager, settingsManager } = options
  const logger = peertubeHelpers.logger

  registerSettings(options.registerSetting)

  const store = new ImageStore(peertubeHelpers.plugin.getDataDirectoryPath(), storageManager, logger)
  await store.init()

  registerRoutes({ router: options.getRouter(), store, peertubeHelpers, settingsManager })

  // Remove files left behind by an interrupted replacement or upload.
  // With several PeerTube processes, only the primary one does it.
  const role = peertubeHelpers.server.getProcessRole?.()
  if (role === undefined || role === 'primary') {
    Promise.all([ store.cleanupOrphans(), store.cleanupUploads() ])
      .catch(err => logger.warn(`Admin message: cleanup failed: ${(err as Error).message}`))
  }
}

export async function unregister () {
  // Uploaded images are kept so that disabling the plugin does not lose them.
  // Use "Delete all" on the image management page before uninstalling to remove them.
}
