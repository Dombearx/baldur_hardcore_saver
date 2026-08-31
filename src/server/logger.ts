const ts = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

export const log = {
  info: (...args: unknown[]) => console.log(`[${ts()}]`, ...args),
  warn: (...args: unknown[]) => console.warn(`[${ts()}] UWAGA:`, ...args),
  error: (...args: unknown[]) => console.error(`[${ts()}] BŁĄD:`, ...args),
};
