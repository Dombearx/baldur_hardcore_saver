import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppConfig, BackupEntry, SaveSlot, StatusPayload } from '../../src/shared/types';
import { api, subscribeToEvents } from './api';
import { BackupCard } from './components/BackupCard';
import { RestoreDialog } from './components/RestoreDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { SlotPanel } from './components/SlotPanel';
import { Toasts, type Toast } from './components/Toasts';
import { formatBytes } from './format';

export function App() {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [slots, setSlots] = useState<SaveSlot[]>([]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupEntry | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const toastId = useRef(0);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedSlotId;

  const pushToast = useCallback((kind: Toast['kind'], text: string) => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((current) => [...current, { id, kind, text }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, nextSlots, nextBackups] = await Promise.all([
        api.status(),
        api.slots(),
        api.backups(selectedRef.current ?? undefined),
      ]);
      setStatus(nextStatus);
      setSlots(nextSlots);
      setBackups(nextBackups);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, selectedSlotId]);

  useEffect(() => {
    return subscribeToEvents((event) => {
      if (event.type === 'backup-created') {
        pushToast(
          'success',
          `Nowa kopia zapisu „${event.backup.saveName}” (${formatBytes(event.backup.sizeBytes)}).`,
        );
      }
      if (event.type === 'restored') pushToast('success', 'Zapis został podmieniony w grze.');
      if (event.type === 'error') pushToast('error', event.message);
      void refresh();
    });
  }, [pushToast, refresh]);

  // Czas zapisu i status gry zmieniają się poza strumieniem zdarzeń.
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const saveConfig = useCallback(
    async (patch: Partial<AppConfig>) => {
      await api.saveConfig(patch);
      await refresh();
    },
    [refresh],
  );

  const toggleWatching = useCallback(async () => {
    if (!status) return;
    try {
      await api.setWatching(!status.watching);
      await refresh();
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : String(error));
    }
  }, [pushToast, refresh, status]);

  const captureNow = useCallback(
    async (slot: SaveSlot) => {
      setBusySlotId(slot.id);
      try {
        const result = await api.capture(slot.id);
        if (result.backup) pushToast('success', 'Zrobiono kopię bieżącego zapisu.');
        else if (result.duplicateOf) pushToast('info', 'Ten zapis jest już zarchiwizowany.');
        else pushToast('info', result.reason ?? 'Kopia nie została utworzona.');
        await refresh();
      } catch (error) {
        pushToast('error', error instanceof Error ? error.message : String(error));
      } finally {
        setBusySlotId(null);
      }
    },
    [pushToast, refresh],
  );

  const toggleTracked = useCallback(
    async (slot: SaveSlot) => {
      const tracked = slots.filter((item) => item.tracked).map((item) => item.id);
      const next = slot.tracked
        ? tracked.filter((id) => id !== slot.id)
        : [...new Set([...tracked, slot.id])];
      // Ręczny wybór ma pierwszeństwo nad heurystyką rozpoznawania Honour Mode.
      await saveConfig({ watchMode: 'selected', trackedSlots: next });
    },
    [saveConfig, slots],
  );

  const confirmRestore = useCallback(
    async (force: boolean) => {
      if (!restoreTarget) return;
      setBusy(true);
      setRestoreError(null);
      try {
        const result = await api.restore(restoreTarget.id, force);
        setRestoreTarget(null);
        pushToast(
          'success',
          result.safetyBackup
            ? 'Zapis podmieniony. Poprzedni stan zachowaliśmy jako kopię „sprzed wczytania”.'
            : 'Zapis podmieniony.',
        );
        await refresh();
      } catch (error) {
        setRestoreError(error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
      }
    },
    [pushToast, refresh, restoreTarget],
  );

  const removeBackup = useCallback(
    async (backup: BackupEntry) => {
      if (!window.confirm(`Usunąć kopię z ${new Date(backup.savedAt).toLocaleString('pl-PL')}?`)) {
        return;
      }
      try {
        await api.deleteBackup(backup.id);
        await refresh();
      } catch (error) {
        pushToast('error', error instanceof Error ? error.message : String(error));
      }
    },
    [pushToast, refresh],
  );

  const visibleBackups = useMemo(
    () => (selectedSlotId ? backups.filter((item) => item.slotId === selectedSlotId) : backups),
    [backups, selectedSlotId],
  );

  const needsSetup = status !== null && !status.config.savegamesPath;

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__brand">
          <h1>BG3 Honor Saver</h1>
          <p>Automatyczne kopie zapisów Honour Mode</p>
        </div>

        <div className="topbar__status">
          <span className={`pill ${status?.watching ? 'pill--on' : 'pill--off'}`}>
            {status?.watching ? 'Obserwuję zapisy' : 'Obserwowanie wyłączone'}
          </span>
          {status?.gameRunning === true && <span className="pill pill--warn">Gra uruchomiona</span>}
          {status && (
            <span className="pill" title={status.config.backupRoot}>
              {status.backupCount} kopii · {formatBytes(status.backupUsageBytes)}
            </span>
          )}
        </div>

        <div className="topbar__actions">
          <button
            type="button"
            className={`btn ${status?.watching ? '' : 'btn--primary'}`}
            onClick={toggleWatching}
            data-testid="toggle-watch"
          >
            {status?.watching ? 'Zatrzymaj' : 'Startuj'}
          </button>
          <button type="button" className="btn" onClick={() => setSettingsOpen(true)}>
            Ustawienia
          </button>
        </div>
      </header>

      {loadError && <p className="banner banner--error">Brak łączności z serwerem: {loadError}</p>}
      {status?.lastError && <p className="banner banner--warn">{status.lastError}</p>}
      {status && !status.isWindows && (
        <p className="banner">
          Uruchomiono poza Windows — automatyczne wykrywanie ścieżek i sprawdzanie, czy gra działa,
          jest niedostępne. Wskaż katalog zapisów ręcznie w ustawieniach.
        </p>
      )}
      {needsSetup && (
        <p className="banner banner--warn">
          Nie znaleziono katalogu zapisów BG3.{' '}
          <button type="button" className="link" onClick={() => setSettingsOpen(true)}>
            Wskaż go ręcznie
          </button>
          .
        </p>
      )}

      <main className="layout">
        <SlotPanel
          slots={slots}
          selectedSlotId={selectedSlotId}
          busySlotId={busySlotId}
          onSelect={setSelectedSlotId}
          onCapture={captureNow}
          onToggleTracked={toggleTracked}
        />

        <section className="backups">
          <div className="backups__head">
            <h2>
              Kopie zapasowe
              {selectedSlotId && <span className="backups__filter">{selectedSlotId}</span>}
            </h2>
            <span className="backups__count">{visibleBackups.length}</span>
          </div>

          {visibleBackups.length === 0 ? (
            <p className="empty">
              Brak kopii. Uruchom obserwowanie i zagraj chwilę — kopia powstanie przy najbliższym
              autozapisie. Możesz też kliknąć „Kopia teraz” przy wybranym zapisie.
            </p>
          ) : (
            <div className="grid">
              {visibleBackups.map((backup) => (
                <BackupCard
                  key={backup.id}
                  backup={backup}
                  busy={busy}
                  onRestore={(target) => {
                    setRestoreError(null);
                    setRestoreTarget(target);
                  }}
                  onTogglePin={async (target) => {
                    await api.updateBackup(target.id, { pinned: !target.pinned });
                    await refresh();
                  }}
                  onDelete={removeBackup}
                  onNote={async (target, note) => {
                    await api.updateBackup(target.id, { note });
                    await refresh();
                  }}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {restoreTarget && (
        <RestoreDialog
          backup={restoreTarget}
          status={status}
          busy={busy}
          error={restoreError}
          onCancel={() => setRestoreTarget(null)}
          onConfirm={confirmRestore}
        />
      )}

      {settingsOpen && status && (
        <SettingsDialog
          status={status}
          onClose={() => setSettingsOpen(false)}
          onSave={saveConfig}
        />
      )}

      <Toasts
        toasts={toasts}
        onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))}
      />
    </div>
  );
}
