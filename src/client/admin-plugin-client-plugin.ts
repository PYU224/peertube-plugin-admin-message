import type { RegisterClientOptions } from '@peertube/peertube-types/client'
import { SETTING, toBoolean } from '../shared/constants'

const MESSAGE_SETTINGS: string[] = [
  SETTING.messageContent,
  SETTING.messageStyle,
  SETTING.messageFontSize,
  SETTING.messagePosition
]

const IMAGE_SETTINGS: string[] = [
  SETTING.imagesPosition,
  SETTING.imagesRotationMode,
  SETTING.imagesSize,
  SETTING.imagesAlign,
  SETTING.imagesBorderWidth,
  SETTING.imagesBorderRadius,
  SETTING.imagesMaxSizeMb
]

// Hides the settings that do not apply with the current values of the plugin settings form.
export function register ({ registerSettingsScript }: RegisterClientOptions) {
  registerSettingsScript({
    isSettingHidden: ({ setting, formValues }) => {
      const messageOn = toBoolean(formValues[SETTING.messageEnabled], true)
      const imagesOn = toBoolean(formValues[SETTING.imagesEnabled], false)
      const name = setting.name ?? ''

      if (MESSAGE_SETTINGS.includes(name)) return !messageOn
      if (IMAGE_SETTINGS.includes(name)) return !imagesOn

      switch (name) {
        case SETTING.imagesRotationInterval:
          return !imagesOn || formValues[SETTING.imagesRotationMode] === 'random'

        case SETTING.imagesWidth:
          return !imagesOn || formValues[SETTING.imagesSize] !== 'custom'

        case SETTING.imagesBorderColor:
          return !imagesOn || String(formValues[SETTING.imagesBorderWidth] ?? '0') === '0'

        case SETTING.samePositionOrder: {
          const imagesPosition = formValues[SETTING.imagesPosition] ?? 'before-description'
          return !messageOn || !imagesOn ||
            String(imagesPosition).startsWith('inside-message') ||
            (formValues[SETTING.messagePosition] ?? 'after-description') !== imagesPosition
        }

        default:
          return false
      }
    }
  })
}
