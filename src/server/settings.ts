import type { RegisterServerOptions } from '@peertube/peertube-types'
import {
  CLIENT_ROUTE,
  DEFAULT_MAX_SIZE_MB,
  DEFAULT_ROTATION_INTERVAL_SECONDS,
  SETTING
} from '../shared/constants'

// Labels are written in English and translated through languages/*.json.
// Settings are public (private: false) because the watch page reads them; never store secrets here.

const POSITION_OPTIONS = [
  { label: 'Above the video player', value: 'before-player' },
  { label: 'Between the video and the description', value: 'before-description' },
  { label: 'Between the description and the comments', value: 'after-description' },
  { label: 'Below the comments', value: 'after-comments' }
]

export function registerSettings (registerSetting: RegisterServerOptions['registerSetting']) {
  // ---------------------------------------------------------------- Message

  registerSetting({
    name: SETTING.messageEnabled,
    label: 'Show the administrator message',
    type: 'input-checkbox',
    default: true,
    private: false
  })

  registerSetting({
    name: SETTING.messageContent,
    label: 'Message content',
    type: 'input-textarea',
    default: 'Welcome to our PeerTube instance!\n\nThis is an admin message.',
    descriptionHTML: 'Markdown and HTML are supported. HTML is sanitized: scripts, forms and javascript: links are removed.',
    private: false
  })

  registerSetting({
    name: SETTING.messageStyle,
    label: 'Message style',
    type: 'select',
    options: [
      { label: 'Information (blue)', value: 'info' },
      { label: 'Warning (orange)', value: 'warning' },
      { label: 'Success (green)', value: 'success' },
      { label: 'Error (red)', value: 'error' },
      { label: 'Default (grey)', value: 'default' },
      { label: 'Transparent (no colour)', value: 'transparent' }
    ],
    default: 'info',
    private: false
  })

  registerSetting({
    name: SETTING.messageFontSize,
    label: 'Message font size',
    type: 'select',
    options: [
      { label: 'Normal (16px)', value: 'normal' },
      { label: 'Large (18px)', value: 'large' },
      { label: 'Extra large (20px)', value: 'extra-large' }
    ],
    default: 'normal',
    private: false
  })

  registerSetting({
    name: SETTING.messagePosition,
    label: 'Message position',
    type: 'select',
    options: POSITION_OPTIONS,
    default: 'after-description',
    private: false
  })

  // ---------------------------------------------------------------- Images

  registerSetting({
    name: SETTING.imagesEnabled,
    label: 'Show the image banner',
    type: 'input-checkbox',
    default: false,
    descriptionHTML: 'Images (PNG, JPEG, GIF, WebP) are uploaded from the image management page. One image is shown at a time.',
    private: false
  })

  registerSetting({
    name: SETTING.imagesManageLink,
    type: 'html',
    html: `<p><a class="peertube-button primary-button" href="/p/${CLIENT_ROUTE}">Manage images / 画像の管理</a></p>`,
    private: false
  })

  registerSetting({
    name: SETTING.imagesPosition,
    label: 'Image banner position',
    type: 'select',
    options: POSITION_OPTIONS,
    default: 'before-description',
    private: false
  })

  registerSetting({
    name: SETTING.imagesRotationMode,
    label: 'Image rotation',
    type: 'select',
    options: [
      { label: 'Switch automatically at a fixed interval', value: 'interval' },
      { label: 'Pick one at random on each page load', value: 'random' }
    ],
    default: 'interval',
    private: false
  })

  registerSetting({
    name: SETTING.imagesRotationInterval,
    label: 'Rotation interval (seconds)',
    type: 'input',
    default: String(DEFAULT_ROTATION_INTERVAL_SECONDS),
    descriptionHTML: 'Between 3 and 3600 seconds.',
    private: false
  })

  registerSetting({
    name: SETTING.imagesMaxSizeMb,
    label: 'Maximum image file size (MB)',
    type: 'input',
    default: String(DEFAULT_MAX_SIZE_MB),
    descriptionHTML: 'Between 0.1 and 50 MB. Animated GIFs can be heavy for visitors: keep them small.',
    private: false
  })

  // ---------------------------------------------------------------- Common

  registerSetting({
    name: SETTING.samePositionOrder,
    label: 'Order when the message and the images share the same position',
    type: 'select',
    options: [
      { label: 'Message first', value: 'message-first' },
      { label: 'Images first', value: 'images-first' }
    ],
    default: 'images-first',
    private: false
  })

  registerSetting({
    name: SETTING.showOnVideo,
    label: 'Show on video pages',
    type: 'input-checkbox',
    default: true,
    descriptionHTML: 'Applies to both the message and the images.',
    private: false
  })

  registerSetting({
    name: SETTING.showOnLive,
    label: 'Show on live pages',
    type: 'input-checkbox',
    default: true,
    descriptionHTML: 'Applies to both the message and the images.',
    private: false
  })
}
