import type { BackupEntry, StatusPayload } from '../../../src/shared/types';
import { formatDate } from '../format';

interface Props {
  backup: BackupEntry;
  status: StatusPayload | null;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (force: boolean) => void;
}

export function RestoreDialog({ backup, status, busy, error, onCancel, onConfirm }: Props) {
  const gameRunning = status?.gameRunning === true;
  const backupBeforeRestore = status?.config.backupBeforeRestore !== false;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" data-testid="restore-dialog">
      <div className="modal">
        <h2>Wczytać ten zapis?</h2>
        <p className="modal__lead">
          <strong>{backup.saveName}</strong> — stan z {formatDate(backup.savedAt)}
        </p>

        <ul className="modal__warnings">
          <li>
            Tryb Honour ma tylko jeden slot: obecny zapis <strong>{backup.slotId}</strong> zostanie
            podmieniony.
          </li>
          <li>
            {backupBeforeRestore
              ? 'Przed podmianą zrobimy automatyczną kopię obecnego stanu, więc operację da się cofnąć.'
              : 'Kopia stanu sprzed wczytania jest wyłączona w ustawieniach — obecny zapis przepadnie.'}
          </li>
          <li>
            Gra musi być <strong>zamknięta</strong>. Uruchomiony BG3 trzyma zapis w pamięci i
            nadpisze podmieniony plik przy najbliższym autozapisie.
          </li>
          <li>
            Jeśli używasz synchronizacji w chmurze (Steam / Larian), uruchom grę dopiero po
            zakończeniu podmiany i wybierz wersję lokalną, gdyby zapytała.
          </li>
        </ul>

        {gameRunning && (
          <p className="modal__alert" data-testid="game-running-alert">
            Wykryto uruchomiony proces gry.
          </p>
        )}
        {error && <p className="modal__alert">{error}</p>}

        <div className="modal__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Anuluj
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => onConfirm(false)}
            disabled={busy}
            data-testid="confirm-restore"
          >
            {busy ? 'Wczytuję…' : 'Wczytaj ten zapis'}
          </button>
          {error && (
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => onConfirm(true)}
              disabled={busy}
            >
              Wymuś mimo to
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
