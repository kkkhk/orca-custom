import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getCodeBuddyStatusBarToggleSearchEntry(): {
  id: StatusBarItem
  title: string
  description: string
  keywords: string[]
  toggleDescription: string
} {
  return {
    id: 'codebuddy',
    title: translate(
      'auto.components.settings.appearance.search.codebuddyTitle',
      'CodeBuddy usage'
    ),
    description: translate(
      'auto.components.settings.appearance.search.codebuddyDescription',
      'Show read-only CodeBuddy Global and China quota usage in the status bar.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.896eb53fd4',
        'status bar'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.codebuddy',
        'codebuddy'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.workbuddy',
        'workbuddy'
      ),
      ...translateSearchKeyword('auto.components.settings.appearance.search.00a028f25f', 'usage')
    ],
    toggleDescription: translate(
      'settings.appearance.statusBar.codebuddyToggleDescription',
      'Read-only Global and CN quota buckets from local CodeBuddy CLI credentials.'
    )
  }
}
