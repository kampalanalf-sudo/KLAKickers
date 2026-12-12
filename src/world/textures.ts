/** Canvas-generated textures (no external assets). */

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  return c;
}

/** Vertical gradient used for the sky dome (map with BackSide on a sphere). */
export function skyGradientCanvas(): HTMLCanvasElement {
  return canvasTexture(4, 512, ctx => {
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    // Sphere UV: v=0 is BOTTOM of the texture in three? Canvas row 0 maps to top in a Plane — for a
    // sphere with standard UV (v=1 at north pole), canvas row 0 is the top of v=0? We just mirror-check.
    g.addColorStop(0.0, '#0b0d1d');   // zenith (top)
    g.addColorStop(0.42, '#1a1436');
    g.addColorStop(0.62, '#33203d');
    g.addColorStop(0.78, '#7a3a44');
    g.addColorStop(0.86, '#e0703a');  // warm horizon band
    g.addColorStop(0.90, '#a34a35');
    g.addColorStop(0.93, '#1a1426');  // below horizon (hidden mostly)
    g.addColorStop(1.0, '#07070f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 512);
  });
}

/** Radial soft glow (sun disc sprite). */
export function glowCanvas(inner = '#fff7e3', mid = '#ffd9a8', outer = 'rgba(255,150,70,0)'): HTMLCanvasElement {
  return canvasTexture(256, 256, ctx => {
    const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
    g.addColorStop(0.0, inner);
    g.addColorStop(0.18, mid);
    g.addColorStop(0.55, 'rgba(255,160,80,0.32)');
    g.addColorStop(1.0, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  });
}

/** Vertical gradient for beacon hologram columns (transparent at both ends). */
export function columnGradientCanvas(hex = '#6ee3ff'): HTMLCanvasElement {
  return canvasTexture(8, 256, ctx => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, 'rgba(110,227,255,0)');
    g.addColorStop(0.18, hexToRgba(hex, 0.85));
    g.addColorStop(0.62, hexToRgba(hex, 0.5));
    g.addColorStop(0.95, 'rgba(110,227,255,0)');
    g.addColorStop(1.0, 'rgba(110,227,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 8, 256);
  });
}

/** Soft circular dot (stars, particles). */
export function dotCanvas(): HTMLCanvasElement {
  return canvasTexture(64, 64, ctx => {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.55)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
