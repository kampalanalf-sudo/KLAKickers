/**
 * Per-device 3D beacons: hologram column + floating core + rings + dashed signal line.
 * All additive/transparent, all procedural (no external assets).
 */

import * as THREE from 'three';
import { columnGradientCanvas, glowCanvas } from './textures';

const CYAN = 0x6ee3ff;
const AMBER = 0xffc46b;

export class BeaconVisual {
  readonly group = new THREE.Group();
  readonly columnMat: THREE.MeshBasicMaterial;
  readonly column: THREE.Mesh;
  readonly coreSprite: THREE.Sprite;
  readonly ringMat: THREE.MeshBasicMaterial;
  readonly ring: THREE.Mesh;
  readonly torusMat: THREE.MeshBasicMaterial;
  readonly torus: THREE.Mesh;
  readonly glowSprite: THREE.Sprite;
  readonly lineMat: THREE.LineDashedMaterial;
  readonly line: THREE.Line;
  readonly pulseSprite: THREE.Sprite;

  captured = false;
  selected = false;
  /** 0..1 distance-based visibility fade (1 = full). Set by the game loop. */
  fade = 1;

  constructor(parent: THREE.Group) {
    const columnTex = new THREE.CanvasTexture(columnGradientCanvas('#6ee3ff'));
    columnTex.colorSpace = THREE.SRGBColorSpace;
    this.columnMat = new THREE.MeshBasicMaterial({
      map: columnTex,
      color: CYAN,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.column = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 5.2, 20, 1, true), this.columnMat);
    this.column.position.y = 2.6;
    this.group.add(this.column);

    const coreTex = new THREE.CanvasTexture(glowCanvas('#ffffff', '#ffe9c9', 'rgba(255,200,120,0)'));
    coreTex.colorSpace = THREE.SRGBColorSpace;
    this.glowSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: coreTex, color: 0xfff0d6, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.glowSprite.scale.setScalar(1.5);
    this.glowSprite.position.y = 4.4;
    this.group.add(this.glowSprite);

    this.coreSprite = this.glowSprite;

    this.ringMat = new THREE.MeshBasicMaterial({
      color: CYAN, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 48), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.06;
    this.group.add(this.ring);

    this.torusMat = new THREE.MeshBasicMaterial({
      color: CYAN, transparent: true, opacity: 0.75, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    this.torus = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.045, 10, 52), this.torusMat);
    this.torus.rotation.x = Math.PI / 2;
    this.torus.position.y = 3.6;
    this.group.add(this.torus);

    // Signal path (dashed) — line from phone to beacon, updated per frame.
    this.lineMat = new THREE.LineDashedMaterial({
      color: CYAN, dashSize: 0.55, gapSize: 0.45, transparent: true, opacity: 0.6, fog: false,
    });
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]);
    this.line = new THREE.Line(lineGeo, this.lineMat);
    this.line.frustumCulled = false;
    this.group.add(this.line);

    // Travelling signal pulse along the line.
    this.pulseSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glowCanvas('#ffffff', '#bfefff', 'rgba(120,220,255,0)')),
      color: CYAN, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.pulseSprite.scale.setScalar(0.7);
    this.group.add(this.pulseSprite);

    parent.add(this.group);
  }

  get visible(): boolean { return this.group.visible; }

  setVisibility(v: boolean): void { this.group.visible = v; this.line.visible = v; this.pulseSprite.visible = v; }

  /** Scale/opacity weight for distant beacons — keeps far beacons honest instead of popping in at full brightness. */
  setDistanceFade(f: number): void {
    this.fade = Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 1;
  }

  setColor(hex: number): void {
    const hexColor = new THREE.Color(hex);
    this.columnMat.color.set(hexColor);
    this.torusMat.color.set(hexColor);
    this.ringMat.color.set(hexColor);
    this.lineMat.color.set(hexColor);
    (this.pulseSprite.material as THREE.SpriteMaterial).color.set(hexColor);
  }

  setCaptured(captured: boolean): void {
    if (captured === this.captured) return;
    this.captured = captured;
    if (captured) {
      this.setColor(AMBER);
      this.columnMat.opacity = 0.4;
      this.torusMat.opacity = 0.4;
      this.ringMat.opacity = 0.5;
      this.glowSprite.material.opacity = 0.7;
    } else {
      this.setColor(CYAN);
      this.columnMat.opacity = 0.85;
      this.torusMat.opacity = 0.75;
      this.ringMat.opacity = 0.85;
      this.glowSprite.material.opacity = 0.95;
    }
  }

  setSelected(selected: boolean): void {
    if (selected === this.selected) return;
    this.selected = selected;
    this.torusMat.opacity = this.captured ? 0.4 : selected ? 1.0 : 0.75;
    this.columnMat.opacity = this.captured ? 0.4 : selected ? 1.0 : 0.85;
  }

  /**
   * Per-frame update. `phone` is world position of the phone; `t` is seconds.
   * Only animate if visible; beacon currently in the world.
   */
  update(phone: { x: number; z: number }, t: number, positionValid: boolean): void {
    if (!this.group.visible) return;
    const f = this.fade;

    const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
    this.columnMat.opacity = (this.captured ? 0.4 : 0.85) * (0.35 + 0.65 * f);
    this.glowSprite.scale.setScalar((1.35 + pulse * 0.45) * (0.55 + 0.45 * f));
    (this.glowSprite.material as THREE.SpriteMaterial).opacity = (this.captured ? 0.7 : 0.95) * (0.3 + 0.7 * f);
    this.ringMat.opacity = (this.captured ? 0.5 : (this.selected ? 1.0 : 0.55 + pulse * 0.3)) * (0.4 + 0.6 * f);
    this.torusMat.opacity = (this.captured ? 0.4 : (this.selected ? 1.0 : 0.75)) * (0.4 + 0.6 * f);
    this.torus.rotation.z = t * 1.4;
    this.torus.position.y = 3.6 + Math.sin(t * 1.15) * 0.28;

    if (!positionValid) {
      this.line.visible = false;
      this.pulseSprite.visible = false;
      return;
    }
    this.line.visible = true;
    this.pulseSprite.visible = true;

    // Update dashed line phone → beacon
    const local = this.group.worldToLocal(new THREE.Vector3(phone.x, 0.35, phone.z));
    this.line.geometry.setFromPoints([new THREE.Vector3(local.x, local.y, local.z), new THREE.Vector3(0, 0.35, 0)]);
    this.line.computeLineDistances();

    // Traveling pulse along the line
    const phase = (t * 0.9) % 1;
    const px = local.x + (0 - local.x) * phase;
    const py = local.y + (0.35 - local.y) * phase;
    const pz = local.z + (0 - local.z) * phase;
    this.pulseSprite.position.set(px, py, pz);
    (this.pulseSprite.material as THREE.SpriteMaterial).opacity = 0.9 * (1 - Math.abs(phase - 0.5) * 2);
  }

  place(x: number, z: number, y = 0): void {
    this.group.position.set(x, y, z);
  }

  dispose(): void {
    this.group.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(m => m.dispose());
      else if (mat) mat.dispose();
    });
    this.group.parent?.remove(this.group);
  }
}

/** A dashed ground ring used for devices whose bearing is not yet located. */
export class UnknownRing {
  readonly group = new THREE.Group();
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;

  constructor(parent: THREE.Group) {
    this.ringMat = new THREE.MeshBasicMaterial({
      color: CYAN, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1.0, 64), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.05;
    this.group.add(this.ring);
    parent.add(this.group);
  }

  setRadius(r: number): void {
    const rr = Math.max(r, 0.6);
    this.ring.scale.setScalar(rr);
  }

  place(x: number, z: number): void {
    this.group.position.set(x, 0, z);
  }

  setVisibility(v: boolean): void { this.group.visible = v; }

  pulse(t: number): void {
    this.ringMat.opacity = 0.3 + 0.25 * (0.5 + 0.5 * Math.sin(t * 3.2));
  }

  dispose(): void {
    this.ring.geometry.dispose();
    this.ringMat.dispose();
    this.group.parent?.remove(this.group);
  }
}
