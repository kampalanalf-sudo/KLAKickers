/**
 * Per-device 3D beacons: floating AI-rendered device image + ground ring +
 * dashed signal line. The hologram column is replaced by the rendered device
 * image (representative, labelled as such) — unnamed devices get the avatar.
 */

import * as THREE from 'three';
import { glowCanvas } from './textures';
import { DeviceSprite } from './device-sprite';

const CYAN = 0x6ee3ff;
const AMBER = 0xffc46b;

export class BeaconVisual {
  readonly group = new THREE.Group();
  readonly coreSprite: THREE.Sprite;      // halo behind the device image
  readonly ringMat: THREE.MeshBasicMaterial;
  readonly ring: THREE.Mesh;
  readonly lineMat: THREE.LineDashedMaterial;
  readonly line: THREE.Line;
  readonly pulseSprite: THREE.Sprite;
  readonly deviceSprite: DeviceSprite;

  captured = false;
  selected = false;
  /** 0..1 distance-based visibility fade (1 = full). Set by the game loop. */
  fade = 1;
  /** True when the device is NOT yet located (trilaterated) — no direction is invented. */
  unlocated = false;
  /** World-units icon diameter (AR-overlay sizing). */
  overlayScale = 1.0;

  private haloTex: THREE.CanvasTexture;

  constructor(parent: THREE.Group) {
    // Soft halo behind the device image — keeps the image legible over any backdrop.
    this.haloTex = new THREE.CanvasTexture(glowCanvas('#ffffff', '#bfefff', 'rgba(110,227,255,0)'));
    this.haloTex.colorSpace = THREE.SRGBColorSpace;
    this.coreSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.haloTex, color: 0x9fe8ff, transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.coreSprite.position.y = 2.1;
    this.coreSprite.scale.setScalar(1.45);
    this.group.add(this.coreSprite);

    // Ground ring (capture)
    this.ringMat = new THREE.MeshBasicMaterial({
      color: CYAN, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 48), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.06;
    this.group.add(this.ring);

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

    // AI-rendered device image — sits at the center of the halo.
    this.deviceSprite = new DeviceSprite(this.group);
    this.deviceSprite.sprite.position.set(0, 2.1, 0);
    this.deviceSprite.setScale(1.0);

    parent.add(this.group);
  }

  /** Point the device sprite at an AI-rendered image (async). */
  setDeviceImage(url: string): void {
    this.deviceSprite.setImage(url);
  }

  get visible(): boolean { return this.group.visible; }

  setVisibility(v: boolean): void {
    this.group.visible = v;
    this.line.visible = v;
    this.pulseSprite.visible = v;
    this.deviceSprite.setVisibility(v);
  }

  /** Scale/opacity weight for distant beacons. */
  setDistanceFade(f: number): void {
    this.fade = Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 1;
    this.deviceSprite.setFade(this.fade);
  }

  /** Set the AR-overlay icon size — the sprite + halo track the same world scale. */
  setOverlayScale(worldUnits: number): void {
    this.overlayScale = Math.max(0.3, worldUnits);
    this.deviceSprite.setScale(this.overlayScale);
    this.coreSprite.scale.setScalar(this.overlayScale * 1.45);
  }

  /** Marker state for a NOT-yet-located device — honest: shows that a device
   *  exists, hides the signal line (no known endpoints), dims the halo. */
  setUnlocatedMarker(v: boolean): void {
    if (this.unlocated === v) return;
    this.unlocated = v;
    this.line.visible = !v;
    this.pulseSprite.visible = !v;
    if (v) {
      this.coreSprite.material.opacity = 0.28;
      this.ringMat.opacity = 0.35;
    } else {
      this.coreSprite.material.opacity = 0.55;
      this.ringMat.opacity = 0.85;
    }
  }

  setColor(hex: number): void {
    const hexColor = new THREE.Color(hex);
    this.ringMat.color.set(hexColor);
    this.lineMat.color.set(hexColor);
    this.coreSprite.material.color.set(hexColor);
    (this.pulseSprite.material as THREE.SpriteMaterial).color.set(hexColor);
  }

  setCaptured(captured: boolean): void {
    if (captured === this.captured) return;
    this.captured = captured;
    if (captured) {
      this.setColor(AMBER);
      this.ringMat.opacity = 0.5;
      this.coreSprite.material.opacity = 0.35;
    } else {
      this.setColor(CYAN);
      this.ringMat.opacity = 0.85;
      this.coreSprite.material.opacity = 0.55;
    }
  }

  setSelected(selected: boolean): void {
    if (selected === this.selected) return;
    this.selected = selected;
    this.ringMat.opacity = this.captured ? 0.5 : selected ? 1.0 : 0.85;
    this.coreSprite.material.opacity = this.captured ? 0.35 : selected ? 0.85 : 0.55;
  }

  /**
   * Per-frame update. `phone` is world position of the phone; `t` is seconds.
   */
  update(phone: { x: number; z: number }, t: number, positionValid: boolean): void {
    if (!this.group.visible) return;
    const f = this.fade;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);

    // Floating device image: gentle bob + halo breathing
    const bob = Math.sin(t * 1.35) * 0.14;
    this.deviceSprite.sprite.position.y = 2.1 + bob;
    this.coreSprite.position.y = 2.1 + bob;
    this.coreSprite.scale.setScalar(this.overlayScale * 1.45 * (0.9 + pulse * 0.2) * (0.55 + 0.45 * f));
    (this.coreSprite.material as THREE.SpriteMaterial).opacity = (this.captured ? 0.35 : this.selected ? 0.85 : 0.55) * (0.3 + 0.7 * f) * (this.unlocated ? 0.55 : 1);
    this.ringMat.opacity = (this.captured ? 0.5 : (this.selected ? 1.0 : 0.55 + pulse * 0.3)) * (0.4 + 0.6 * f) * (this.unlocated ? 0.5 : 1);

    if (!positionValid || this.unlocated) {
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
    this.deviceSprite.dispose();
    this.haloTex.dispose();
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
