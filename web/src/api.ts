import type {
  AppConfig,
  BackupEntry,
  RestoreResult,
  SaveSlot,
  ServerEvent,
  StatusPayload,
} from '../../src/shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!response.ok) {
    let message = `Blad ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // odpowiedź bez JSON-a - zostaje kod statusu
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export interface CaptureResponse {
  backup: BackupEntry | null;
  duplicateOf?: BackupEntry;
  reason?: string;
}

export const api = {
  status: () => request<StatusPayload>('/api/status'),
  slots: () => request<SaveSlot[]>('/api/slots'),
  backups: (slotId?: string) =>
    request<BackupEntry[]>(`/api/backups${slotId ? `?slotId=${encodeURIComponent(slotId)}` : ''}`),
  capture: (slotId: string, force = false) =>
    request<CaptureResponse>(`/api/slots/${encodeURIComponent(slotId)}/capture`, {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),
  restore: (id: string, force = false) =>
    request<RestoreResult>(`/api/backups/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),
  updateBackup: (id: string, patch: { note?: string; pinned?: boolean }) =>
    request<BackupEntry>(`/api/backups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteBackup: (id: string) =>
    request<{ ok: true }>(`/api/backups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveConfig: (patch: Partial<AppConfig>) =>
    request<AppConfig>('/api/config', { method: 'PUT', body: JSON.stringify(patch) }),
  setWatching: (enabled: boolean) =>
    request<{ watching: boolean }>('/api/watch', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
};

/** Strumień zdarzeń serwera (nowa kopia, przywrócenie, błąd watchera). */
export function subscribeToEvents(onEvent: (event: ServerEvent) => void): () => void {
  const source = new EventSource('/api/events');
  source.onmessage = (message) => {
    try {
      onEvent(JSON.parse(message.data) as ServerEvent);
    } catch {
      // ignorujemy uszkodzone ramki
    }
  };
  return () => source.close();
}
