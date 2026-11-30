import { useState } from 'react';
import type { TabId } from './types/flashmaster';
import { useLocalBridge } from './hooks/useLocalBridge';
import { useWebUSB } from './hooks/useWebUSB';
import { useFileSystem } from './hooks/useFileSystem';
import { TopBar } from './components/TopBar';
import { TabNav } from './components/TabNav';
import { DeviceDetailsTab } from './components/DeviceDetailsTab';
import { BackupTab } from './components/BackupTab';
import { FirmwareTab } from './components/FirmwareTab';
import { ToolsTab } from './components/ToolsTab';
import { PcManagerTab } from './components/PcManagerTab';
import { LocalBridgeModal } from './components/LocalBridgeModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('details');
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);

  const {
    bridge,
    checkBridge,
    openInExplorer,
    runChkdsk,
    repairVolume,
    quickFormatPartition,
    streamBridgeNdjson,
    extractFirmwareViaBridge,
    flashFirmwareViaBridge,
  } = useLocalBridge();

  const {
    usbInfo,
    usbError,
    isWebUsbSupported,
    requestUsbDevice,
    setManualUsbInfo,
  } = useWebUSB();

  const {
    rootHandle,
    entries,
    summary,
    scanning,
    fsError,
    backupProgress,
    isDirectoryPickerSupported,
    mountDirectory,
    rescanCurrent,
    deleteEntries,
    runBackup,
    resetBackupProgress,
    runIntegrityScan,
    quickFormatHandle,
    secureWipeHandle,
    injectDecoysHandle,
  } = useFileSystem();

  return (
    <div className="min-h-screen w-full overflow-x-hidden px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <TopBar
          driveName={summary?.name ?? null}
          bridge={bridge}
          scanning={scanning}
          onSelectDrive={() => void mountDirectory()}
          onOpenBridgeModal={() => setBridgeModalOpen(true)}
        />

        <TabNav activeTab={activeTab} onChangeTab={setActiveTab} />

        {fsError && (
          <div className="rounded-2xl border border-amber-300/35 bg-amber-500/15 px-4 py-3 text-xs sm:text-sm text-amber-100">
            {fsError}
          </div>
        )}

        <main className="pb-6">
          {activeTab === 'details' && (
            <DeviceDetailsTab
              summary={summary}
              usbInfo={usbInfo}
              usbError={usbError}
              isWebUsbSupported={isWebUsbSupported}
              onRequestWebUsb={() => void requestUsbDevice()}
              bridge={bridge}
              onMountDrive={() => void mountDirectory()}
              onRescan={() => void rescanCurrent()}
              onOpenBridgeModal={() => setBridgeModalOpen(true)}
              scanning={scanning}
            />
          )}

          {activeTab === 'backup' && (
            <BackupTab
              rootName={summary?.name ?? null}
              entries={entries}
              scanning={scanning}
              isDirectoryPickerSupported={isDirectoryPickerSupported}
              backupProgress={backupProgress}
              bridge={bridge}
              onMountDrive={() => void mountDirectory()}
              onStartBackup={runBackup}
              onResetBackupProgress={resetBackupProgress}
              onDeleteEntries={deleteEntries}
              onOpenExplorer={openInExplorer}
            />
          )}

          {activeTab === 'firmware' && (
            <FirmwareTab
              usbInfo={usbInfo}
              bridge={bridge}
              rootHandle={rootHandle}
              summary={summary}
              onRequestWebUsb={() => void requestUsbDevice()}
              onSetManualUsb={setManualUsbInfo}
              onRunIntegrityScan={runIntegrityScan}
              onRunBridgeChkdsk={runChkdsk}
              onRepairVolume={repairVolume}
              onExtractFirmware={extractFirmwareViaBridge}
              onFlashFirmware={flashFirmwareViaBridge}
              onOpenBridgeModal={() => setBridgeModalOpen(true)}
              onMountDrive={() => void mountDirectory()}
            />
          )}

          {activeTab === 'tools' && (
            <ToolsTab
              rootHandle={rootHandle}
              rootName={summary?.name ?? null}
              bridge={bridge}
              onMountDrive={() => void mountDirectory()}
              onQuickFormatHandle={quickFormatHandle}
              onSecureWipeHandle={secureWipeHandle}
              onInjectDecoysHandle={injectDecoysHandle}
              onBridgeQuickFormat={quickFormatPartition}
              onStreamBridgeNdjson={streamBridgeNdjson}
            />
          )}

          {activeTab === 'pc' && (
            <PcManagerTab
              bridge={bridge}
              onRefreshBridge={() => void checkBridge(false)}
              onOpenBridgeModal={() => setBridgeModalOpen(true)}
              onQuickFormatHandle={quickFormatHandle}
              onSecureWipeHandle={secureWipeHandle}
              onInjectDecoysHandle={injectDecoysHandle}
              onBridgeQuickFormat={quickFormatPartition}
              onStreamBridgeNdjson={streamBridgeNdjson}
            />
          )}
        </main>
      </div>

      <LocalBridgeModal
        open={bridgeModalOpen}
        onClose={() => setBridgeModalOpen(false)}
        bridge={bridge}
        onCheckConnection={() => void checkBridge(false)}
      />
    </div>
  );
}
