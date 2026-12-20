/**
 * Backdrop manager — the "real place" environment behind the AR world.
 *
 * Three sources (priority order):
 *   1. Google Street View Static image (only when the user has configured
 *      lat/lng + key — via window.KLA_MAPS or localStorage 'kla-maps',
 *      never hardcoded in the repo). Daytime only, never at night.
 *   2. Baked day/night photos (public/backdrop/day.jpg | night.jpg).
 *   3. Procedural dusk sky (the app's original look — no backdrop photo).
 *
 * Day vs night is derived from the LOCAL clock (06:30–19:30 = day). The effective
 * mode is user-overridable: AUTO → PROCEDURAL → DAY → NIGHT → AUTO…
 *
 * Honesty contract: this is a backdrop, not a live location feed. The user’s own
 * coordinates are never read, sent anywhere, or stored — the config is
 * operator-supplied and lives in public/local.config.js (gitignored, optional).
 * The live camera feed ALWAYS wins over the backdrop.
 */

export type BackdropMode = 'auto' | 'procedural' | 'day' | 'night';
export const BACKDROP_MODES: BackdropMode[] = ['auto', 'procedural', 'day', 'night'];

const DAY_START_HOUR = 6.5;   // local
const DAY_END_HOUR = 19.5;    // local
const REFRESH_MS = 2000;      // min time between Street View refreshes
const HEADING_DELTA_DEG = 8;  // heading change that triggers a Street View refresh

interface MapsConfig { lat: number; lng: number; key: string; }

export class Backdrop {
  private mode: BackdropMode = 'auto';
  private readonly element: HTMLElement;
  private readonly img: HTMLImageElement;
  private readonly getWorld: () => { setBackdropActive(on: boolean): void } | null;
  private readonly getHeading: () => number;
  private readonly getCameraActive: () => boolean;

  private mapsConfig: MapsConfig | null = null;
  private mapsChecked = false;
  private mapsFailed = false;
  private lastHeading = -999;
  private lastRefresh = 0;

  constructor(
    element: HTMLElement,
    getWorld: () => { setBackdropActive(on: boolean): void } | null,
    getHeading: () => number,
    getCameraActive: () => boolean,
  ) {
    this.element = element;
    this.getWorld = getWorld;
    this.getHeading = getHeading;
    this.getCameraActive = getCameraActive;

    this.img = document.createElement('img');
    this.img.alt = '';
    this.img.draggable = false;
    this.img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
    this.img.addEventListener('error', () => {
      // A bad/blocked URL must never kill the app — degrade to the photo.
      if (this.img.src.includes('streetview')) {
        this.mapsFailed = true;
        this.apply();
      }
    });
    this.element.replaceChildren(this.img);
    this.element.style.display = 'none';
  }

  get currentMode(): BackdropMode { return this.mode; }

  /** AUTO → PROCEDURAL → DAY → NIGHT → AUTO… */
  toggle(): BackdropMode {
    const idx = BACKDROP_MODES.indexOf(this.mode);
    this.mode = BACKDROP_MODES[(idx + 1) % BACKDROP_MODES.length];
    this.mapsFailed = false;
    this.apply();
    return this.mode;
  }

  /** Per-frame tick — refreshes Street View on real heading changes. */
  update(now: number): void {
    if (this.mode === 'procedural' || this.mode === 'night') return;
    if (this.getCameraActive()) return;
    if (!this.isDay()) return;
    const maps = this.readMaps();
    if (!maps || this.mapsFailed) return;
    const heading = this.getHeading();
    if (Math.abs(heading - this.lastHeading) >= HEADING_DELTA_DEG || now - this.lastRefresh >= REFRESH_MS) {
      this.lastHeading = heading;
      this.lastRefresh = now;
      this.apply();
    }
  }

  /** Apply the current mode: choose URL, show/hide, set world strip. */
  apply(): void {
    // Live camera always beats the backdrop.
    if (this.getCameraActive()) {
      this.setWorldBackdrop(false);
      this.element.style.display = 'none';
      return;
    }

    if (this.mode === 'procedural') {
      this.setWorldBackdrop(false);
      this.element.style.display = 'none';
      return;
    }

    const night = this.mode === 'night' || (this.mode === 'auto' && !this.isDay());
    const heading = this.getHeading();
    const maps = !night ? this.readMaps() : null;

    let url: string;
    if (maps && !this.mapsFailed) {
      // Daytime, operator-configured Google Street View — heading-locked.
      const h = Math.round(((heading % 360) + 360) % 360);
      url = `https://maps.googleapis.com/maps/api/streetview?size=960x720&location=${encodeURIComponent(String(maps.lat))},${encodeURIComponent(String(maps.lng))}&heading=${h}&fov=95&key=${encodeURIComponent(maps.key)}`;
      this.lastHeading = h;
    } else {
      url = night ? 'backdrop/night.jpg' : 'backdrop/day.jpg';
    }

    this.element.style.display = 'block';
    this.setWorldBackdrop(true);

    if (this.img.getAttribute('src') !== url) {
      this.img.src = url;
    }
  }

  /** True when the local clock is inside the day window. */
  private isDay(): boolean {
    const d = new Date();
    const h = d.getHours() + d.getMinutes() / 60;
    return h >= DAY_START_HOUR && h < DAY_END_HOUR;
  }

  private setWorldBackdrop(on: boolean): void {
    const w = this.getWorld();
    if (w) w.setBackdropActive(on);
  }

  /**
   * Read operator-supplied maps config. NEVER hardcodes coordinates —
   * comes from public/local.config.js (window.KLA_MAPS) or localStorage
   * ('kla-maps'), both of which are operator-owned.
   */
  private readMaps(): MapsConfig | null {
    if (this.mapsChecked) return this.mapsConfig;
    this.mapsChecked = true;
    try {
      const w = window as unknown as { KLA_MAPS?: unknown };
      let raw: unknown = w.KLA_MAPS;
      if (!raw) {
        const s = localStorage.getItem('kla-maps');
        if (s) raw = JSON.parse(s);
      }
      if (raw && typeof raw === 'object') {
        const r = raw as Record<string, unknown>;
        const lat = typeof r.lat === 'number' ? r.lat : Number(r.lat);
        const lng = typeof r.lng === 'number' ? r.lng : Number(r.lng);
        if (Number.isFinite(lat) && Math.abs(lat) <= 90
          && Number.isFinite(lng) && Math.abs(lng) <= 180
          && typeof r.key === 'string' && r.key.length > 8) {
          this.mapsConfig = { lat, lng, key: r.key };
        }
      }
    } catch { /* not configured — fall back to the baked photos */ }
    return this.mapsConfig;
  }

  dispose(): void {
    this.img.src = '';
    this.element.replaceChildren();
    this.element.style.display = 'none';
  }
}
