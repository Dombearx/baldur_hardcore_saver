import type { SaveSlot } from '../../../src/shared/types';
import { formatBytes, formatDate } from '../format';

interface Props {
  slots: SaveSlot[];
  selectedSlotId: string | null;
  busySlotId: string | null;
  onSelect: (slotId: string | null) => void;
  onCapture: (slot: SaveSlot) => void;
  onToggleTracked: (slot: SaveSlot) => void;
}

export function SlotPanel({
  slots,
  selectedSlotId,
  busySlotId,
  onSelect,
  onCapture,
  onToggleTracked,
}: Props) {
  return (
    <aside className="slots" data-testid="slot-panel">
      <div className="slots__head">
        <h2>Zapisy w grze</h2>
        <button
          type="button"
          className={`chip${selectedSlotId === null ? ' chip--active' : ''}`}
          onClick={() => onSelect(null)}
        >
          Wszystkie kopie
        </button>
      </div>

      {slots.length === 0 && (
        <p className="empty">
          Nie znaleziono żadnych zapisów. Sprawdź ścieżkę w ustawieniach — powinna wskazywać katalog
          <code>Savegames\Story</code>.
        </p>
      )}

      <ul className="slots__list">
        {slots.map((slot) => (
          <li
            key={slot.id}
            className={`slot${selectedSlotId === slot.id ? ' slot--active' : ''}`}
            data-testid="slot-item"
          >
            <button type="button" className="slot__main" onClick={() => onSelect(slot.id)}>
              {slot.screenshotFile ? (
                <img
                  className="slot__shot"
                  src={`/api/slots/${encodeURIComponent(slot.id)}/screenshot`}
                  alt=""
                  loading="lazy"
                />
              ) : (
                <span className="slot__shot slot__shot--empty" />
              )}
              <span className="slot__info">
                <span className="slot__name">
                  {slot.name}
                  {slot.isHonour && <span className="badge badge--honour">Honour</span>}
                </span>
                <span className="slot__sub">
                  {formatDate(slot.savedAt)} · {formatBytes(slot.sizeBytes)} · kopii:{' '}
                  {slot.backupCount}
                </span>
              </span>
            </button>
            <div className="slot__actions">
              <label className="switch switch--small">
                <input
                  type="checkbox"
                  checked={slot.tracked}
                  onChange={() => onToggleTracked(slot)}
                />
                <span>śledź</span>
              </label>
              <button
                type="button"
                className="btn btn--small"
                disabled={busySlotId === slot.id}
                onClick={() => onCapture(slot)}
              >
                Kopia teraz
              </button>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
