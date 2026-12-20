/**
 * Device sprite — AR rendering of BLE devices in the 3D world.
 *
 * A circular "hologram disk": the AI-rendered device image sits inside a soft
 * radial disc (additive blending on the dusk scene). Unnamed devices get the
 * human avatar; named ones get the best-matching rendered image. If a texture
 * fails to load (network, 404, OTA-style asset failure), the sprite falls back
 * to a procedural placeholder disc drawn locally — the app never shows a blank
 * disc or a broken image.
 */

import * as THREE from 'three';

const TEXTURE_CACHE = new Map<string, THREE.Texture>();
let _circularAlpha: THREE.CanvasTexture | null = null;

function circularAlpha(): THREE.CanvasTexture {
  if (_circularAlpha) return _circularAlpha;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 30, 128, 128, 126);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.88, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  _circularAlpha = new THREE.CanvasTexture(c);
  return _circularAlpha;
}

/** Procedural fallback disc — used when the AI image can't be loaded. */
function fallbackTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 20, 128, 128, 124);
  g.addColorStop(0, '#12233a');
  g.addColorStop(0.6, '#0c1524');
  g.addColorStop(1, '#070b16');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(110,227,255,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#6ee3ff';
  ctx.font = 'bold 84px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 128, 132);
  return new THREE.CanvasTexture(c);
}

export class DeviceSprite {
  readonly sprite: THREE.Sprite;
  private disposed = false;
  private targetUrl: string | null = null;
  private currentUrl: string | null = null;
  private fallback = false;
  private scale = 1;
  private fade = 1;

  constructor(parent: THREE.Group) {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: null,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      fog: false,
      alphaMap: circularAlpha(),
      opacity: 1,
    }));
    this.sprite.scale.set(1.0, 1.0, 1);
    this.sprite.renderOrder = 20;
    parent.add(this.sprite);
  }

  /** Point the sprite at an AI-rendered image (async). */
  setImage(url: string): void {
    if (this.targetUrl === url) return;
    this.targetUrl = url;
    if (this.currentUrl === url) return;
    this.load(url);
  }

  private load(url: string): void {
    const cached = TEXTURE_CACHE.get(url);
    if (cached) {
      this.apply(cached, url);
      return;
    }
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        TEXTURE_CACHE.set(url, tex);
        if (this.disposed || this.targetUrl !== url) return;
        this.apply(tex, url);
      },
      undefined,
      () => {
        if (this.disposed || this.targetUrl !== url) return;
        this.fallback = true;
        this.apply(fallbackTexture(), url);
      },
    );
  }

  private apply(tex: THREE.Texture, url: string): void {
    this.currentUrl = url;
    this.fallback = false;
    (this.sprite.material as THREE.SpriteMaterial).map = tex;
    (this.sprite.material as THREE.SpriteMaterial).needsUpdate = true;
    this.applyScale();
  }

  /** Scale / opacity weight — matches the beacon fade so distant devices dim. */
  setFade(f: number): void {
    this.fade = Number.isFinite(f) ? Math.max(0.02, Math.min(1, f)) : 1;
    this.applyScale();
  }

  /** World-width diameter of the icon as a fixed overlay — kept modest so the
   *  hologram reads as an AR marker, never a screen-covering blob. */
  setScale(worldUnits: number): void {
    this.scale = Math.max(0.2, worldUnits);
    this.applyScale();
  }

  private applyScale(): void {
    const m = this.sprite.material as THREE.SpriteMaterial;
    const s = this.scale;
    this.sprite.scale.set(s, s, 1);
    m.opacity = 0.35 + 0.65 * this.fade;
  }

  setVisibility(v: boolean): void {
    this.sprite.visible = v;
  }

  dispose(): void {
    this.disposed = true;
    this.sprite.parent?.remove(this.sprite);
    const m = this.sprite.material as THREE.SpriteMaterial;
    // The map is owned by the (shared) texture cache — never dispose it here,
    // nor the shared alphaMap.
    m.map = null;
    m.alphaMap = null;
    m.dispose();
  }
}
