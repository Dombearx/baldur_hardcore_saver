import { useState } from 'react';
import type { AppConfig, StatusPayload, WatchMode } from '../../../src/shared/types';

interface Props {
  status: StatusPayload;
  onClose: () => void;
  onSave: (patch: Partial<AppConfig>) => Promise<void>;
}

export function SettingsDialog({ status, onClose, onSave }: Props) {
  const [form, setForm] = useState<AppConfig>(status.config);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = <K extends keyof AppConfig>(key: K, value: AppConfig[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(form);
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" data-testid="settings-dialog">
      <div className="modal modal--wide">
        <h2>Ustawienia</h2>

        <label className="field">
          <span>Katalog zapisów gry (Savegames\Story)</span>
          <input
            type="text"
            value={form.savegamesPath ?? ''}
            spellCheck={false}
            onChange={(event) => update('savegamesPath', event.target.value || null)}
            placeholder="%LOCALAPPDATA%\Larian Studios\Baldur's Gate 3\PlayerProfiles\Public\Savegames\Story"
          />
        </label>

        {status.detectedProfiles.length > 0 && (
          <div className="profiles">
            <span className="profiles__label">Wykryte profile:</span>
            {status.detectedProfiles.map((profile) => (
              <button
                key={profile.storyPath}
                type="button"
                className="chip"
                onClick={() => update('savegamesPath', profile.storyPath)}
              >
                {profile.profileName} ({profile.saveCount})
              </button>
            ))}
          </div>
        )}

        <label className="field">
          <span>Katalog kopii zapasowych</span>
          <input
            type="text"
            value={form.backupRoot}
            spellCheck={false}
            onChange={(event) => update('backupRoot', event.target.value)}
          />
        </label>

        <label className="field">
          <span>Które zapisy backupować automatycznie</span>
          <select
            value={form.watchMode}
            onChange={(event) => update('watchMode', event.target.value as WatchMode)}
          >
            <option value="honour">Tylko rozpoznane jako Honour Mode</option>
            <option value="all">Wszystkie zapisy</option>
            <option value="selected">Tylko zaznaczone ręcznie</option>
          </select>
        </label>

        <label className="field">
          <span>Ile kopii trzymać na zapis (0 = bez limitu, przypięte zawsze zostają)</span>
          <input
            type="number"
            min={0}
            max={999}
            value={form.maxBackupsPerSlot}
            onChange={(event) => update('maxBackupsPerSlot', Number(event.target.value))}
          />
        </label>

        <label className="switch">
          <input
            type="checkbox"
            checked={form.autoWatch}
            onChange={(event) => update('autoWatch', event.target.checked)}
          />
          <span>Uruchamiaj obserwowanie zapisów od razu po starcie aplikacji</span>
        </label>

        <label className="switch">
          <input
            type="checkbox"
            checked={form.backupBeforeRestore}
            onChange={(event) => update('backupBeforeRestore', event.target.checked)}
          />
          <span>Rób kopię obecnego stanu przed każdym wczytaniem</span>
        </label>

        {error && <p className="modal__alert">{error}</p>}

        <div className="modal__actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Anuluj
          </button>
          <button type="button" className="btn btn--primary" onClick={submit} disabled={saving}>
            {saving ? 'Zapisuję…' : 'Zapisz'}
          </button>
        </div>
      </div>
    </div>
  );
}
