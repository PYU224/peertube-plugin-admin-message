import type { RegisterServerOptions } from '@peertube/peertube-types'
import {
  CLIENT_ROUTE,
  DEFAULT_IMAGES_WIDTH,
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
    options: [
      ...POSITION_OPTIONS,
      { label: 'Inside the message box, above the text', value: 'inside-message-top' },
      { label: 'Inside the message box, below the text', value: 'inside-message-bottom' }
    ],
    default: 'before-description',
    descriptionHTML: 'When the message is not displayed, images placed inside the message box are shown at the message position.',
    private: false
  })

  registerSetting({
    name: SETTING.imagesSize,
    label: 'Image display size',
    type: 'select',
    options: [
      { label: 'Original size (reduced to fit the screen)', value: 'original' },
      { label: 'Full width', value: 'full' },
      { label: 'Custom width', value: 'custom' }
    ],
    default: 'original',
    descriptionHTML: 'Images never exceed the available width: they shrink on small screens.',
    private: false
  })

  registerSetting({
    name: SETTING.imagesWidth,
    label: 'Image width (px)',
    type: 'input',
    default: String(DEFAULT_IMAGES_WIDTH),
    descriptionHTML: 'Between 50 and 2000 px. The height follows the image proportions.',
    private: false
  })

  registerSetting({
    name: SETTING.imagesAlign,
    label: 'Image alignment',
    type: 'select',
    options: [
      { label: 'Center', value: 'center' },
      { label: 'Left', value: 'left' },
      { label: 'Right', value: 'right' }
    ],
    default: 'center',
    private: false
  })

  registerSetting({
    name: SETTING.imagesBorderWidth,
    label: 'Image border',
    type: 'select',
    options: [
      { label: 'None', value: '0' },
      { label: 'Thin (1px)', value: '1' },
      { label: 'Normal (2px)', value: '2' },
      { label: 'Thick (4px)', value: '4' },
      { label: 'Extra thick (8px)', value: '8' }
    ],
    default: '0',
    private: false
  })

  registerSetting({
    name: SETTING.imagesBorderColor,
    label: 'Image border colour',
    type: 'input',
    default: '',
    descriptionHTML: 'A CSS colour such as #ff9800, rgb(255, 152, 0) or orange. Leave empty to use the colour of the message style.',
    private: false
  })

  registerSetting({
    name: SETTING.imagesBorderRadius,
    label: 'Image corners',
    type: 'select',
    options: [
      { label: 'Square', value: '0' },
      { label: 'Slightly rounded (4px)', value: '4' },
      { label: 'Rounded (8px)', value: '8' },
      { label: 'Very rounded (16px)', value: '16' }
    ],
    default: '0',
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
