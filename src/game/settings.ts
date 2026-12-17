export interface Settings {
  sensitivity: number;
  /** Horizontal FOV in degrees. */
  fov: number;
  /** Internal render height in pixels (width follows the window aspect). */
  renderHeight: number;
  bloom: boolean;
  scanlines: boolean;
  volume: number;
}

const KEY = 'deadgrid.settings';

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1,
  fov: 90,
  renderHeight: 360,
  bloom: true,
  scanlines: false,
  volume: 0.8,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    /* ignore corrupt settings */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
