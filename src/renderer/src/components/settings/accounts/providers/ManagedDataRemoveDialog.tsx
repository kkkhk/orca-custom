import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../../ui/dialog'
import type { Translate } from '@/i18n/use-translate'
import { joinAccountDetails } from '../scope/accounts-pane-runtime'

/** 移除托管账号配置（OpenCode / Devin / Muse）前的确认弹窗。 */
export function ManagedDataRemoveDialog({
  open,
  providerName,
  accountLabel,
  onClose,
  onConfirm,
  t
}: {
  open: boolean
  providerName: string
  accountLabel?: string
  onClose: () => void
  onConfirm: () => void
  t: Translate
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t('accounts.managedData.removeTitle', 'Remove managed account?')}
          </DialogTitle>
          {accountLabel && (
            <p className="text-sm font-medium break-words">
              {joinAccountDetails([providerName, accountLabel])}
            </p>
          )}
          <DialogDescription>
            {t(
              'accounts.managedData.removeDescription',
              'Stop agents using this profile first. Removal deletes its saved credentials and conversation data. Your system login stays unchanged.'
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('accounts.managedData.cancel', 'Cancel')}
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            {t('accounts.managedData.remove', 'Remove')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
