import { useState } from 'react';
import type { BackupEntry } from '../../../src/shared/types';
import { formatBytes, formatDate, formatRelative, originLabel } from '../format';

interface Props {
  backup: BackupEntry;
  busy: boolean;
  onRestore: (backup: BackupEntry) => void;
  onTogglePin: (backup: BackupEntry) => void;
  onDelete: (backup: BackupEntry) => void;
  onNote: (backup: BackupEntry, note: string) => void;
}

export function BackupCard({ backup, busy, onRestore, onTogglePin, onDelete, onNote }: Props) {
  const [editingNote, setEditingNote] = useState(false);
  const [note, setNote] = useState(backup.note);

  const submitNote = () => {
    setEditingNote(false);
    if (note !== backup.note) onNote(backup, note);
  };

  return (
    <article className={`card${backup.pinned ? ' card--pinned' : ''}`} data-testid="backup-card">
      <div className="card__shot">
        {backup.screenshotFile ? (
          <img
            src={`/api/backups/${encodeURIComponent(backup.id)}/screenshot`}
            alt={`Zrzut ekranu z zapisu ${backup.saveName}`}
            loading="lazy"
          />
        ) : (
          <div className="card__shot--empty">brak zrzutu ekranu</div>
        )}
        <span className={`badge badge--${backup.origin}`}>{originLabel[backup.origin]}</span>
        {backup.pinned && <span className="badge badge--pin">przypięta</span>}
      </div>

      <div className="card__body">
        <h3 className="card__title" title={backup.slotId}>
          {backup.saveName}
        </h3>
        <dl className="card__meta">
          <div>
            <dt>Zapis w grze</dt>
            <dd>{formatDate(backup.savedAt)}</dd>
          </div>
          <div>
            <dt>Kopia</dt>
            <dd title={formatDate(backup.capturedAt)}>{formatRelative(backup.capturedAt)}</dd>
          </div>
          <div>
            <dt>Rozmiar</dt>
            <dd>{formatBytes(backup.sizeBytes)}</dd>
          </div>
        </dl>

        {editingNote ? (
          <input
            className="card__note-input"
            value={note}
            autoFocus
            maxLength={200}
            placeholder="np. przed walką z Ketheric"
            onChange={(event) => setNote(event.target.value)}
            onBlur={submitNote}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submitNote();
              if (event.key === 'Escape') {
                setNote(backup.note);
                setEditingNote(false);
              }
            }}
          />
        ) : (
          <button type="button" className="card__note" onClick={() => setEditingNote(true)}>
            {backup.note || 'Dodaj notatkę…'}
          </button>
        )}

        <div className="card__actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => onRestore(backup)}
          >
            Wczytaj
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => onTogglePin(backup)}>
            {backup.pinned ? 'Odepnij' : 'Przypnij'}
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy || backup.pinned}
            title={backup.pinned ? 'Odepnij, żeby usunąć' : 'Usuń kopię'}
            onClick={() => onDelete(backup)}
          >
            Usuń
          </button>
        </div>
      </div>
    </article>
  );
}
