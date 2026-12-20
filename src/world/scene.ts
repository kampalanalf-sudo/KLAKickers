/**
 * Hyper-realistic dusk environment: sky, sun, terrain, props, dust, shadows.
 * Receives a per-frame camera update via setCamera().
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { skyGradientCanvas, glowCanvas, dotCanvas } from './textures';

export interface CameraState {
  x: number;
  y: number;
  z: number;
  heading: number;   // compass degrees
  pitch: number;     // radians (YXZ, on three camera)
  roll: number;      // radians
}

export class WorldRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly beaconLayer: THREE.Group;
  readonly groundRing: THREE.Mesh;
  readonly scanRings: THREE.Mesh[] = [];

  private sky: THREE.Mesh;
  private sunLight: THREE.DirectionalLight;
  private dustSystem: THREE.Points;
  private worldGroup: THREE.Group = new THREE.Group();
  private dustData!: Float32Array;
  private dustCount = 520;
  private stars: THREE.Points;
  private sunSprite: THREE.Sprite;
  private terrain: THREE.Mesh = new THREE.Mesh();
  private props: THREE.Group = new THREE.Group();
  private isMobile: boolean;
  private backdropActive = false;
  private liveRoomActive = false;

  private clock = new THREE.Clock();
  private contextLost = false;

  private readonly container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;

    this.isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.matchMedia('(pointer: coarse)').matches;

    // Renderer ------------------------------------------------------------
    // NOTE: keep the renderer params identical to the shipped baseline
    // (default premultipliedAlpha, alpha: true) — the canvas composites over the
    // #world-root CSS background and the #backdrop layer; changing compositing
    // here once produced a black-looking canvas with additive glows on iOS/Android.
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.7 : 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'world-canvas';
    container.appendChild(this.renderer.domElement);

    // Track WebGL context loss: mobile browsers (and some desktop) suspend the
    // GPU while a native permission dialog is open or the tab backgrounds — we
    // must not keep rendering a dead canvas. Game rebuilds the renderer.
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });

    // Scene ---------------------------------------------------------------
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1a1626, 0.0048);

    this.camera = new THREE.PerspectiveCamera(76, container.clientWidth / container.clientHeight, 0.1, 1200);
    this.camera.rotation.order = 'YXZ';

    // Environment (IBL) — guarded, falls back quietly.
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environment = env;
      (this.scene as any).environmentIntensity = 0.32;
      pmrem.dispose();
    } catch { /* no IBL — hemisphere light still carries the scene */ }

    // Lights ---------------------------------------------------------------
    this.sunLight = new THREE.DirectionalLight(0xffc38a, 3.4);
    this.sunLight.position.set(-140, 75, -190);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.isMobile ? 1024 : 2048, this.isMobile ? 1024 : 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 600;
    this.sunLight.shadow.camera.left = -90;
    this.sunLight.shadow.camera.right = 90;
    this.sunLight.shadow.camera.top = 90;
    this.sunLight.shadow.camera.bottom = -90;
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.sunLight.target = new THREE.Object3D();
    this.scene.add(this.sunLight.target);

    const hemi = new THREE.HemisphereLight(0x4a5578, 0x33241e, 0.55);
    this.scene.add(hemi);

    // Sky, sun, stars ------------------------------------------------------
    this.sky = this.buildSky();
    this.worldGroup.add(this.sky);
    const sunTex = new THREE.CanvasTexture(glowCanvas());
    sunTex.colorSpace = THREE.SRGBColorSpace;
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunTex, color: 0xffcf9a, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.sunSprite.position.set(-420, 95, -520);
    this.sunSprite.scale.setScalar(560);
    this.worldGroup.add(this.sunSprite);

    this.stars = this.buildStars();
    this.worldGroup.add(this.stars);

    // Terrain + props --------------------------------------------------------
    this.terrain = this.buildTerrain();
    this.worldGroup.add(this.terrain);
    this.props = this.buildProps();
    this.worldGroup.add(this.props);

    this.scene.add(this.worldGroup);

    // Ground capture ring ---------------------------------------------------
    this.groundRing = this.buildCaptureRing(2.5);
    this.scene.add(this.groundRing);

    // Scan pulse ring pool ---------------------------------------------------
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.0, 64),
        new THREE.MeshBasicMaterial({ color: 0x6ee3ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      ring.visible = false;
      this.scanRings.push(ring);
      this.scene.add(ring);
    }

    // Beacon layer — per-device beacons go here.
    this.beaconLayer = new THREE.Group();
    this.scene.add(this.beaconLayer);

    // Dust motes -------------------------------------------------------------
    this.dustSystem = this.buildDust();
    this.worldGroup.add(this.dustSystem);

    this.resize();
    window.addEventListener('resize', this.resize);
  }

  // ---------- builders ------------------------------------------------------

  private buildSky(): THREE.Mesh {
    const texture = new THREE.CanvasTexture(skyGradientCanvas());
    texture.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.SphereGeometry(700, 32, 24);
    const mat = new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false });
    return new THREE.Mesh(geo, mat);
  }

  private buildStars(): THREE.Points {
    const N = 420;
    const positions = new Float32Array(N * 3);
    const sizes = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const r = 640;
      // upper hemisphere
      const phi = Math.acos(1 - Math.random() * 0.95);   // 0..~72°
      const theta = Math.random() * Math.PI * 2;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) + 20;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      sizes[i] = Math.random() < 0.06 ? 2.6 : Math.random() < 0.4 ? 1.7 : 1.1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pointTex = new THREE.CanvasTexture(dotCanvas());
    const mat = new THREE.PointsMaterial({
      color: 0xd8e4ff,
      size: 1.6,
      map: pointTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    return new THREE.Points(geo, mat);
  }

  private buildTerrain(): THREE.Mesh {
    const size = 260;
    const segs = this.isMobile ? 110 : 150;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const colorLow = new THREE.Color(0x231a2c);
    const colorMid = new THREE.Color(0x3a2530);
    const colorHigh = new THREE.Color(0x6d4952);
    const colorMountain = new THREE.Color(0x4c3a4f);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dist = Math.hypot(x, z);
      // rolling ground with distant mountains
      let y = 0.6 * Math.sin(x * 0.045 + z * 0.031) + 0.45 * Math.sin(x * 0.11 - z * 0.075 + 2.1)
        + 0.35 * Math.cos(x * 0.021 - z * 0.043 + 1.2);
      // valley flatten near the origin (the playground)
      const flatten = THREE.MathUtils.smoothstep(dist, 6, 26);
      y *= flatten;
      // distant ridge by distance — silhouette mountains
      if (dist > 60) y += Math.pow((dist - 60) / 70, 2.2) * 38;

      pos.setY(i, y);

      // vertex colors by height + jitter
      const t = THREE.MathUtils.clamp((y + 2) / 44, 0, 1);
      let col: THREE.Color;
      if (t < 0.25) col = colorLow.clone().lerp(colorMid, t / 0.25);
      else if (t < 0.65) col = colorMid.clone().lerp(colorHigh, (t - 0.25) / 0.4);
      else col = colorHigh.clone().lerp(colorMountain, (t - 0.65) / 0.35);
      const jitter = 0.92 + Math.random() * 0.16;
      colors[i * 3] = col.r * jitter;
      colors[i * 3 + 1] = col.g * jitter;
      colors[i * 3 + 2] = col.b * jitter;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.97,
      metalness: 0.0,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildProps(): THREE.Group {
    const group = new THREE.Group();
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x352a35, roughness: 0.95, flatShading: true });
    const rockMat2 = new THREE.MeshStandardMaterial({ color: 0x4a3542, roughness: 0.9, flatShading: true });

    const rand = mulberry32(42);
    // Scatter rocks — keep the playable radius (center) clear of clutter.
    for (let i = 0; i < 46; i++) {
      const r = 22 + rand() * 95;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.5 + Math.pow(rand(), 2.1) * 4.6;
      const rock = new THREE.Mesh(rockGeo, rand() < 0.5 ? rockMat : rockMat2);
      rock.position.set(x, terrainHeight(x, z) + s * 0.28, z);
      rock.scale.set(s * (0.75 + rand() * 0.5), s * (0.5 + rand() * 0.35), s * (0.75 + rand() * 0.5));
      rock.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    }

    // Stylized pines: cone stacks.
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1.7, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 0.95 });
    const foliageGeoA = new THREE.ConeGeometry(1.35, 2.7, 7);
    const foliageGeoB = new THREE.ConeGeometry(0.95, 2.1, 7);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x1c2b28, roughness: 0.92, flatShading: true });
    for (let i = 0; i < 24; i++) {
      const r = 14 + rand() * 85;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.8 + rand() * 1.9;
      const tree = new THREE.Group();
      const base = terrainHeight(x, z);

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.set(0, 0.85 * s, 0);
      trunk.scale.setScalar(s);
      trunk.castShadow = true;
      tree.add(trunk);

      const f1 = new THREE.Mesh(foliageGeoA, foliageMat);
      f1.position.set(0, (1.7 + 1.15) * s, 0);
      f1.scale.setScalar(s);
      f1.castShadow = true;
      tree.add(f1);

      const f2 = new THREE.Mesh(foliageGeoB, foliageMat);
      f2.position.set(0, (1.7 + 2.35) * s, 0);
      f2.scale.setScalar(s);
      f2.castShadow = true;
      tree.add(f2);

      tree.position.set(x, base, z);
      tree.rotation.y = rand() * Math.PI * 2;
      group.add(tree);
    }

    return group;
  }

  private buildCaptureRing(radius: number): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x4fe3ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
    });
    const geo = new THREE.RingGeometry(radius - 0.28, radius, 72);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.07;
    return mesh;
  }

  private buildDust(): THREE.Points {
    const N = this.dustCount;
    const positions = new Float32Array(N * 3);
    // per-particle: baseX, baseY, baseZ, phase, driftRate (5 floats)
    this.dustData = new Float32Array(N * 5);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.pow(Math.random(), 0.7) * 90;
      const bx = Math.cos(a) * r;
      const by = 0.4 + Math.random() * 14;
      const bz = Math.sin(a) * r;
      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;
      this.dustData[i * 5] = bx;
      this.dustData[i * 5 + 1] = by;
      this.dustData[i * 5 + 2] = bz;
      this.dustData[i * 5 + 3] = Math.random() * Math.PI * 2;
      this.dustData[i * 5 + 4] = 0.4 + Math.random() * 1.1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pointTex = new THREE.CanvasTexture(dotCanvas());
    const mat = new THREE.PointsMaterial({
      color: 0xffc27d,
      size: 0.16,
      map: pointTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    return new THREE.Points(geo, mat);
  }

  // ---------- runtime ------------------------------------------------------

  setCamera(state: CameraState): void {
    this.camera.position.set(state.x, state.y, state.z);
    this.camera.rotation.y = -state.heading * (Math.PI / 180);
    this.camera.rotation.x = state.pitch;
    this.camera.rotation.z = state.roll;
    this.camera.updateMatrixWorld();
    // keep sky + stars centered on the camera so they never clip
    this.sky.position.set(state.x, state.y, state.z);
    this.stars.position.set(state.x, state.y, state.z);
    // sun light follows the phone
    this.sunLight.position.set(state.x - 140, 75, state.z - 190);
    this.sunLight.target.position.set(state.x, 0, state.z);
    this.groundRing.position.set(state.x, 0.07, state.z);
  }

  /** Trigger a scan pulse ring at the phone position. */
  pulseAt(x: number, z: number): void {
    if (this.backdropActive) return;
    const ring = this.scanRings.find(r => !r.visible);
    if (!ring) return;
    ring.visible = true;
    ring.position.set(x, 0.08, z);
    ring.scale.setScalar(0.5);
    (ring.material as THREE.MeshBasicMaterial).opacity = 0.7;
  }

  private updatePulseRings(dt: number): void {
    for (const ring of this.scanRings) {
      if (!ring.visible) continue;
      const mat = ring.material as THREE.MeshBasicMaterial;
      ring.scale.addScalar(dt * 9);
      mat.opacity -= dt * 0.55;
      if (mat.opacity <= 0.02) {
        ring.visible = false;
        mat.opacity = 0;
      }
    }
  }

  private updateDust(time: number): void {
    const pos = this.dustSystem.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.dustCount; i++) {
      const bx = this.dustData[i * 5];
      const by = this.dustData[i * 5 + 1];
      const bz = this.dustData[i * 5 + 2];
      const phase = this.dustData[i * 5 + 3];
      const drift = this.dustData[i * 5 + 4];
      pos.setX(i, bx + Math.cos(time * 0.22 * drift + phase) * 1.6);
      pos.setY(i, by + Math.sin(time * 0.35 * drift + phase) * 0.9);
      pos.setZ(i, bz + Math.sin(time * 0.28 * drift + phase * 1.3) * 1.6);
    }
    pos.needsUpdate = true;
  }

  get isContextLost(): boolean { return this.contextLost; }

  render(): void {
    if (this.contextLost) return;      // canvas is dead; Game rebuilds it
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    this.updatePulseRings(dt);
    this.updateDust(t);
    // gentle sun glow throb
    (this.sunSprite.material as THREE.SpriteMaterial).opacity = 0.78 + Math.sin(t * 0.8) * 0.06;
    this.renderer.render(this.scene, this.camera);
  }

  /** Live-camera mode: hide the fictional world, keep only beacons/rings. */
  setLiveRoom(on: boolean): void {
    this.liveRoomActive = on;
    this.applyVisibility();
  }

  /**
   * Backdrop mode: replace the fictional dusk world with a real backdrop image
   * (baked day/night photo or user-configured Google Street View). Hides the
   * sky/sun/stars/terrain/props/dust and the capture ring; beacons keep rendering.
   */
  setBackdropActive(on: boolean): void {
    if (this.backdropActive === on) return;
    this.backdropActive = on;
    this.applyVisibility();
    this.groundRing.visible = !on;
    for (const ring of this.scanRings) if (on) ring.visible = false;
    this.scene.fog = on ? null : new THREE.FogExp2(0x1a1626, 0.0048);
  }

  get isBackdropActive(): boolean { return this.backdropActive; }

  /** worldGroup must hide in BOTH live-room and backdrop modes. */
  private applyVisibility(): void {
    this.worldGroup.visible = !this.liveRoomActive && !this.backdropActive;
  }

  resize = (): void => {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  /** Project a world point to CSS pixel coordinates of the container. Returns null if behind camera. */
  projectToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    // honest behind-camera check in view space (camera looks down its local -Z)
    const view = new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
    const inFront = view.z < 0;
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: inFront && v.z < 1 && Number.isFinite(v.x) && Number.isFinite(v.y),
    };
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    this.renderer.dispose();
    this.scene.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(m => m.dispose());
      else if (mat) mat.dispose();
    });
    this.container.removeChild(this.renderer.domElement);
  }
}

/** Deterministic pseudo-random generator. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Same height function as the terrain (roughly — for prop placement). */
function terrainHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  let y = 0.6 * Math.sin(x * 0.045 + z * 0.031) + 0.45 * Math.sin(x * 0.11 - z * 0.075 + 2.1)
    + 0.35 * Math.cos(x * 0.021 - z * 0.043 + 1.2);
  const flatten = dist < 6 ? 0 : THREE.MathUtils.smoothstep(dist, 6, 26);
  y *= flatten;
  if (dist > 60) y += Math.pow((dist - 60) / 70, 2.2) * 38;
  return y;
}
