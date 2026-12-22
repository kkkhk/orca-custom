import { afterEach, describe, expect, it, vi } from 'vitest'

const checkForUpdatesSpy = vi.fn()
const checkForUpdatesFromMenuSpy = vi.fn()
const downloadUpdateSpy = vi.fn()

vi.mock('./lifecycle/updater-setup', () => ({
  UpdaterSetup: class {
    getUpdateStatus = vi.fn(() => ({ state: 'idle' }))
    isQuittingForUpdate = vi.fn(() => false)
    isNativeUpdateInstallUnderWay = vi.fn(() => false)
    applyTeamPolicyBeforeQuit = vi.fn()
    applyAutomaticUpdatesSetting = vi.fn()
    checkForUpdates = checkForUpdatesSpy
    checkForUpdatesFromMenu = checkForUpdatesFromMenuSpy
    downloadUpdate = downloadUpdateSpy
  }
}))

vi.mock('../orca-profiles/cloud-auth/desktop-client-report', () => ({
  setDesktopReportUpdateStatus: vi.fn()
}))

vi.mock('./updater-service-slot', () => ({
  registerUpdaterService: vi.fn()
}))

describe('custom build disables official stablyai/orca auto-updater by default', () => {
  const originalFlag = process.env.ORCA_ENABLE_OFFICIAL_AUTO_UPDATER

  afterEach(() => {
    checkForUpdatesSpy.mockClear()
    checkForUpdatesFromMenuSpy.mockClear()
    downloadUpdateSpy.mockClear()
    if (originalFlag === undefined) {
      delete process.env.ORCA_ENABLE_OFFICIAL_AUTO_UPDATER
    } else {
      process.env.ORCA_ENABLE_OFFICIAL_AUTO_UPDATER = originalFlag
    }
  })

  it('blocks official update checks and downloads unless explicitly opted in', async () => {
    delete process.env.ORCA_ENABLE_OFFICIAL_AUTO_UPDATER
    const service = await import('./updater-service')

    service.checkForUpdates()
    service.checkForUpdatesFromMenu({ userInitiated: true })
    service.downloadUpdate()

    expect(checkForUpdatesSpy).not.toHaveBeenCalled()
    expect(checkForUpdatesFromMenuSpy).not.toHaveBeenCalled()
    expect(downloadUpdateSpy).not.toHaveBeenCalled()
  })
})
