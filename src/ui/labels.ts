/**
 * Floating HTML labels for 3D beacons — positioned via world→screen projection.
 */

import { cardinalFromBearing, fmtDistance } from './hud';

export interface LabelData {
  name: string;
  distance: number | null;
  /** ±1σ uncertainty band in meters (null = none / unknown). */
  distanceSigma: number | null;
  bearing: number | null;
  relativeBearing: number | null;
  confidence: number;
  captured: boolean;
  positionKnown: boolean;
  /** True when no beacon txPower was reported (distance is a 0 dBm assumption). */
  txAssumed: boolean;
}

export class BeaconLabels {
  private container: HTMLElement;
  private labels = new Map<string, { el: HTMLElement; lastText: string }>();

  constructor(container: HTMLElement) {
    this.container = container;
  }

  get size(): number { return this.labels.size; }

  ensure(id: string): void {
    if (this.labels.has(id)) return;
    const el = document.createElement('div');
    el.className = 'beacon-label';
    el.dataset.id = id;
    el.innerHTML = `
      <div class="beacon-label-name"></div>
      <div class="beacon-label-meta"></div>
      <div class="beacon-label-line"></div>
    `;
    this.container.appendChild(el);
    this.labels.set(id, { el, lastText: '' });
  }

  remove(id: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.el.remove();
      this.labels.delete(id);
    }
  }

  update(id: string, data: LabelData, screen: { x: number; y: number; visible: boolean } | null): void {
    const l = this.labels.get(id);
    if (!l) return;
    if (!screen || !screen.visible) {
      l.el.style.opacity = '0';
      return;
    }
    const bearingTxt = data.positionKnown && data.bearing !== null
      ? `${cardinalFromBearing(data.bearing)} · ${Math.round(data.bearing)}°`
      : 'bearing —';
    const relTxt = data.relativeBearing !== null && data.bearing !== null
      ? ` · rel ${data.relativeBearing >= 0 ? 'R' : 'L'}${Math.abs(Math.round(data.relativeBearing))}°`
      : '';
    const conf = Math.round(data.confidence * 100);
    const confTxt = data.positionKnown ? `${conf}%` : 'locating…';

    const sigmaTxt = data.distanceSigma !== null && Number.isFinite(data.distanceSigma) && data.distanceSigma > 0.15
      ? ` ± ${fmtDistance(data.distanceSigma)}`
      : '';
    const estTxt = data.txAssumed ? ' · EST' : '';
    const nameText = `${esc(data.name)}${data.captured ? ' ✓' : ''}`;
    const metaText = `${fmtDistance(data.distance)}${sigmaTxt} · ${bearingTxt}${relTxt}${estTxt}`;
    const key = `${nameText}|${metaText}|${confTxt}|${data.captured}`;
    if (key !== l.lastText) {
      l.lastText = key;
      const [nameEl, metaEl] = [l.el.querySelector('.beacon-label-name'), l.el.querySelector('.beacon-label-meta')] as unknown as HTMLElement[];
      nameEl!.textContent = nameText;
      metaEl!.textContent = `${metaText} · ${confTxt}`;
      l.el.classList.toggle('captured', data.captured);
      l.el.classList.toggle('uncalibrated', data.txAssumed);
    }
    l.el.style.opacity = '1';
    l.el.style.transform = `translate(-50%, -100%) translate(${screen.x}px, ${screen.y - 34}px)`;
  }

  clear(): void {
    for (const l of this.labels.values()) l.el.remove();
    this.labels.clear();
  }
}

function esc(s: string): string {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);
}
