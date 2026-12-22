/**
 * Game orchestrator — the full loop:
 *   arm (BLE scan, camera, sensors) → track (orientation/motion + beacons) →
 *   capture (distance < capture radius) → results.
 *
 * Game logic is modular and deliberately minimal: capture radius, points and
 * streaks are settings here, designed to be replaced as the game logic evolves.
 */

import { WorldRenderer } from '../world/scene';
import { serviceName } from '../ble/scanner';
import type { BleAdvertisement } from '../ble/scanner';
import { createScanner, isNativePlatform } from '../ble/native';
import { maybeSyncSession } from '../cloud/sync';
import { RssEstimator } from '../core/signal';
import { Trilateration } from '../core/trilateration';
import { OrientationTracker } from '../ar/orientation';
import { MotionTracker } from '../ar/motion';
import { DemoPose } from '../ar/demo';
import { BeaconVisual, UnknownRing } from '../world/beacons';
import { Backdrop } from '../world/backdrop';
import { classifyDevice, deviceImageUrl, displayNameFor } from '../core/device-type';
import { Hud } from '../ui/hud';
import type { DeviceRow, SessionStats } from '../ui/hud';
import { BeaconLabels } from '../ui/labels';
import { Ambience } from '../audio/ambience';
import { bearingTo, relativeBearing } from '../core/coordinate';

export const CAPTURE_RADIUS_M = 2.5;
const SESSION_CAP_SEC = 300;
const TICK_STATS_MS = 200;
const TICK_BEACON_MS = 150;

export type GameState = 'idle' | 'arming' | 'scanning' | 'results';

interface Beacon {
  id: string;
  /** Raw BLE name as reported (used for classification + image). */
  rawName: string | null;
  /** Display name — device names beginning with "T" render as SPIRO EV BIKE. */
  name: string;
  badge: string | null;
  appearance: number | null;
  estimator: RssEstimator;
  trilat: Trilateration;
  lastSeen: number;
  lastRssi: number | null;
  lastTx: number | null;
  visual: BeaconVisual | null;
  unknownRing: UnknownRing | null;
  labelId: string;
  captured: boolean;
  capturedAt: number | null;
  capturedDistance: number | null;
  points: number;
  // smoothed display values
  distance: number | null;
  distanceSigma: number;
  confidence: number;
  position: { x: number; z: number } | null;
  bearing: number | null;
  relBearing: number | null;
  selected: boolean;
  /** True when no beacon txPower was reported (distance is uncalibrated). */
  txAssumed: boolean;
}

export class Game {
  state: GameState = 'idle';

  private hud: Hud;
  private world: WorldRenderer | null;
  private scanner = createScanner();
  private orientation: OrientationTracker;
  private motion = new MotionTracker();
  private demoPose: DemoPose | null = null;
  private labels: BeaconLabels;
  private ambience = new Ambience();
  private beacons = new Map<string, Beacon>();
  private selectedId: string | null = null;
  private backdrop: Backdrop | null = null;

  private demoMode = false;
  private cameraStream: MediaStream | null = null;
  private cameraActive = false;
  private camVideo: HTMLVideoElement | null = null;
  private sensorsGranted = false;

  private startedAt = 0;
  private score = 0;
  private captured = 0;
  private lastTickStats = 0;
  private lastBeaconUpdate = 0;
  private lastWorldRebuild = 0;
  private sessionTimer = 0;

  private readonly worldRoot: HTMLElement;
  private readonly labelContainer: HTMLElement;

  constructor(
    worldRoot: HTMLElement,
    labelContainer: HTMLElement,
    hudRoot: HTMLElement,
    backdropRoot?: HTMLElement | null,
  ) {
    this.worldRoot = worldRoot;
    this.labelContainer = labelContainer;

    // The 3D world is optional: if WebGL is unavailable/blocked, keep the app
    // alive (BLE scan + HUD + start screen) and say so instead of dying silently.
    try {
      this.world = new WorldRenderer(worldRoot);
    } catch (err) {
      this.world = null;
      // clean up any partially-created canvas
      try { worldRoot.querySelectorAll('canvas').forEach(c => c.remove()); } catch { /* ignore */ }
      worldRoot.classList.add('no-webgl');
      console.error('KLAKickers: 3D world unavailable —', err);
    }

    this.hud = new Hud(hudRoot , {
      onBegin: () => void this.start(),
      onStop: () => this.stop(),
      onRecenter: () => this.recenter(),
      onMute: () => this.toggleMute(),
      onDemoToggle: () => this.toggleDemo(),
      onDemoDone: () => this.toggleDemo(),
      onSelectDevice: (id) => this.selectDevice(id),
      onRestart: () => void this.restart(),
      onEnvToggle: () => this.toggleBackdrop(),
      onRetryCamera: () => void this.retryCamera(),
    });
    this.orientation = new OrientationTracker();
    this.labels = new BeaconLabels(labelContainer);

    // Backdrop: day/night "real place" environment behind the AR world.
    // Optional — the app must survive its absence (e.g. headless/test).
    if (backdropRoot) {
      try {
        this.backdrop = new Backdrop(
          backdropRoot,
          () => this.world,
          () => this.headingNow(),
          () => this.cameraActive,
        );
        this.hud.setEnvLabel('AUTO');
      } catch { this.backdrop = null; }
    }
    const demoEnabled = this.detectDemoMode();
    this.demoMode = demoEnabled;
    this.demoPose = demoEnabled ? new DemoPose(worldRoot) : null;
    this.hud.setDemoVisible(true);
    this.hud.setDemoActive(demoEnabled);
    if (!this.world) {
      this.hud.setFatalError(
        'Live 3D world unavailable (WebGL) — scanning and tracking still work; beacons will not render.',
      );
    }
    this.hud.showStart();
  }

  // ---------- lifecycle ----------------------------------------------------

  private detectDemoMode(): boolean {
    // Desktop-sized pointer → default to demo pose (real sensors are not present
    // on those machines). Phones use their physical sensors by default.
    return typeof window !== 'undefined'
      && !!window.matchMedia?.('(pointer: fine)').matches;
  }

  /** Start the session: permissions + scan. */
  async start(): Promise<void> {
    if (this.state === 'arming' || this.state === 'scanning') return;
    this.state = 'arming';

    this.hud.showHUD();
    this.hud.setScanStatus('ARMING…');
    this.hud.setChips('pending', 'pending', 'pending');

    // Camera FIRST — the permission prompt is tied to the Begin Scan user gesture.
    // Anything delayed behind a 6-second timeout can expire the activation window,
    // so the prompt never appears.
    await this.withTimeout(this.setupCamera(), 6000);

    // Sensors (iOS permission flows) — hard-capped so a hanging prompt can't freeze the session
    await this.withTimeout(this.ensureMotionPermissions(), 6000);

    // BLE scan
    try {
      await this.scanner.start();
    } catch { /* handled via status */ }

    await this.ambience.start();

    // orientation listener only when not in demo mode
    if (!this.demoMode) {
      this.orientation.attach();
    }

    if (this.world) this.world.setLiveRoom(this.cameraActive);

    this.hud.setChips(
      this.scanner.status === 'scanning' ? 'ok' : 'off',
      this.cameraActive ? 'ok' : 'off',
      this.demoMode || this.sensorsGranted || this.orientation.hasRealData || this.motion.hasRealData ? 'ok' : 'warn',
    );

    const st = this.scanner.status;
    this.hud.setScanStatus(
      st === 'scanning' ? 'SCANNING…'
        : st === 'unsupported' ? 'WEB BLUETOOTH UNSUPPORTED'
          : st === 'denied' ? 'BLE ACCESS DENIED'
            : 'BLE UNAVAILABLE',
    );

    this.hud.showHUD();
    this.state = 'scanning';
    this.startedAt = Date.now();
    this.sessionTimer = 0;

    if (this.demoMode) {
      if (!this.demoPose) this.demoPose = new DemoPose(this.worldRoot);
      const st = this.demoPose.getState();
      this.orientation.setDemoPose(st.heading, st.pitch, st.roll);
    }
  }

  private async ensureMotionPermissions(): Promise<void> {
    try {
      const Dev = DeviceMotionEvent as any;
      if (typeof Dev?.requestPermission === 'function') {
        const p = await Dev.requestPermission();
        if (p === 'granted') this.sensorsGranted = true;
      } else {
        this.sensorsGranted = 'DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window;
      }
    } catch { this.sensorsGranted = false; }

    try {
      const DevO = DeviceOrientationEvent as any;
      if (typeof DevO?.requestPermission === 'function') {
        const p = await DevO.requestPermission();
        this.sensorsGranted = p === 'granted' || this.sensorsGranted;
      }
    } catch { /* ignore */ }

    // attach motion listener
    window.addEventListener('devicemotion', this.onDeviceMotion, true);
  }

  private onDeviceMotion = (e: DeviceMotionEvent) => {
    const acc = e.acceleration || e.accelerationIncludingGravity;
    if (!acc) return;
    this.motion.update(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0, Date.now(), this.orientation.getState().heading);
  };

  private async withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
    let timer = 0;
    try {
      return await Promise.race([
        p,
        new Promise<undefined>(resolve => { timer = window.setTimeout(() => resolve(undefined), ms); }),
      ]);
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  private async setupCamera(): Promise<void> {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      const container = this.worldRoot.parentElement?.querySelector('#camera-feed');
      if (!container) return;
      const video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('muted', '');
      video.srcObject = stream;
      container.appendChild(video);
      await video.play().catch(() => undefined);
      // Give the playback a beat to actually start before claiming AR mode.
      await new Promise<void>(resolve => {
        const t = window.setTimeout(resolve, 220);
        if (video.readyState >= 2) { window.clearTimeout(t); resolve(); }
      });
      const playing = video.readyState >= 2 || !video.paused;
      if (playing) {
        this.camVideo = video;
        this.cameraStream = stream;
        this.cameraActive = true;
        (this.worldRoot as HTMLElement).classList.add('ar-camera');
      } else {
        // Camera unusable — keep cameraActive=false so AR mode falls back to the
        // fictional world instead of a black box.
        try { video.remove(); } catch { /* ignore */ }
        try { stream.getTracks().forEach((t: MediaStreamTrack) => t.stop()); } catch { /* ignore */ }
        this.cameraActive = false;
        (this.worldRoot as HTMLElement).classList.remove('ar-camera');
      }
    } catch {
      this.cameraActive = false;
      (this.worldRoot as HTMLElement).classList.remove('ar-camera');
    }
    // live-camera mode: hide the fictional 3D world (keep beacons/rings)
    if (this.world) this.world.setLiveRoom(this.cameraActive);
  }

  /** Re-request camera permission — runs synchronously with a HUD user gesture.
   *  Toggle: if the camera is up, stop it (fall back to the dusk world). */
  private async retryCamera(): Promise<void> {
    if (this.cameraActive) {
      this.stopCamera();
      if (this.world) this.world.setLiveRoom(false);
      this.hud.setChips(
        this.scanner.status === 'scanning' ? 'ok' : 'off',
        'off',
        this.demoMode || this.sensorsGranted || this.orientation.hasRealData || this.motion.hasRealData ? 'ok' : 'warn',
      );
      this.hud.setScanStatus('CAMERA STOPPED');
      return;
    }
    await this.setupCamera();
    this.hud.setChips(
      this.scanner.status === 'scanning' ? 'ok' : 'off',
      this.cameraActive ? 'ok' : 'off',
      this.demoMode || this.sensorsGranted || this.orientation.hasRealData || this.motion.hasRealData ? 'ok' : 'warn',
    );
    this.hud.setScanStatus(this.cameraActive ? 'SCANNING…' : 'CAMERA UNAVAILABLE');
  }

  private stopCamera(): void {
    try { this.cameraStream?.getTracks().forEach((t: MediaStreamTrack) => t.stop()); } catch { /* ignore */ }
    try { this.camVideo?.remove(); } catch { /* ignore */ }
    this.camVideo = null;
    this.cameraStream = null;
    this.cameraActive = false;
    (this.worldRoot as HTMLElement).classList.remove('ar-camera');
  }

  private toggleMute(): void {
    const muted = this.ambience.toggleMute();
    this.hud.setMuted(muted);
  }

  private toggleDemo(): void {
    const next = !this.demoMode;
    this.demoMode = next;

    if (this.demoPose) {
      this.demoPose.dispose();
      this.demoPose = null;
    }

    if (next) {
      this.orientation.detach();
      this.motion.reset();
      this.demoPose = new DemoPose(this.worldRoot);
      const st = this.demoPose.getState();
      this.orientation.setDemoPose(st.heading, st.pitch, st.roll);
    } else {
      this.orientation.attach();
    }

    this.hud.setDemoActive(next);
  }

  recenter(): void {
    this.motion.reset();
    this.demoPose?.reset();
    for (const b of this.beacons.values()) b.trilat.reset();
    this.hud.setScanStatus(this.state === 'scanning' ? 'RE-CENTERED' : 'STANDBY');
  }

  selectDevice(id: string | null): void {
    this.selectedId = id;
    for (const b of this.beacons.values()) b.selected = (b.id === id);
    this.hud.setSelected(id);
  }

  stop(): void {
    if (this.state === 'idle' || this.state === 'results') return;
    this.state = 'results';
    this.scanner.stop();
    window.removeEventListener('devicemotion', this.onDeviceMotion, true);
    this.orientation.detach();
    this.demoPose?.dispose();
    this.demoPose = null;
    this.stopCamera();
    if (this.world) this.world.setLiveRoom(false);
    this.labels.clear();
    for (const b of this.beacons.values()) {
      b.visual?.setVisibility(false);
      b.unknownRing?.setVisibility(false);
    }

    this.ambience.dispose();

    const duration = Math.max(1, Math.round((Date.now() - this.startedAt) / 1000));
    const n = this.beacons.size;
    const capturedB = [...this.beacons.values()].filter(b => b.captured);
    const accuracies = capturedB.map(b => b.distance).filter((d): d is number => d !== null && Number.isFinite(d));
    const meanAcc = accuracies.length ? accuracies.reduce((s, d) => s + d, 0) / accuracies.length : null;
    const conf = [...this.beacons.values()].map(b => b.confidence).filter(c => Number.isFinite(c));
    const meanConf = conf.length ? conf.reduce((s, c) => s + c, 0) / conf.length : 0;

    let best = 0;
    try {
      best = parseInt(localStorage.getItem('klakickers-best') ?? '0', 10) || 0;
    } catch { /* ignore */ }
    if (this.score > best) {
      best = this.score;
      try { localStorage.setItem('klakickers-best', String(best)); } catch { /* ignore */ }
    }

    const stats: SessionStats = {
      durationSec: duration,
      discovered: n,
      captured: this.captured,
      score: this.score,
      bestScore: best,
      meanAccuracyM: meanAcc,
      meanConfidence: meanConf,
    };

    // Opt-in cloud sync — silent, redacted, off by default. Never throws.
    try {
      const classifications: Record<string, number> = {};
      for (const b of this.beacons.values()) {
        const kind = b.rawName ? classifyDevice(b.rawName, b.appearance) : 'generic';
        classifications[kind] = (classifications[kind] ?? 0) + 1;
      }
      void maybeSyncSession({
        durationSec: duration,
        discovered: n,
        captured: this.captured,
        score: this.score,
        classifications,
        source: isNativePlatform() ? 'android' : 'web',
      });
    } catch { /* sync must never disturb the game */ }

    this.hud.showResults(stats);
  }

  /** Restart: full reset + begin again. */
  async restart(): Promise<void> {
    this.stop();
    for (const b of [...this.beacons.values()]) {
      this.removeBeacon(b);
    }
    this.beacons.clear();
    this.score = 0;
    this.captured = 0;
    this.selectedId = null;
    this.motion.reset();
    this.demoPose?.reset();
    this.hud.setScanStatus('ARMING…');
    await this.start();
  }

  // ---------- per-frame ----------------------------------------------------

  private lastTickMs = 0;
  /** Monotonic animation time in seconds (independent of wall clock). */
  private animTime = 0;

  tick(now: number): void {
    const rawDt = this.lastTickMs ? (now - this.lastTickMs) / 1000 : 1 / 60;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.1);
    this.lastTickMs = now;
    this.animTime += dt;

    // The 3D world must be alive at ALL times (start screen, AR view, results) —
    // never freeze the canvas just because the session hasn't started.
    // Mobile browsers lose the WebGL context while native permission dialogs
    // (camera, BLE) are open — rebuild the renderer from that spot.
    // throttle: a dead-GPU loop must not rebuild every frame
    if (this.world?.isContextLost && Date.now() - this.lastWorldRebuild > 4000) {
      this.lastWorldRebuild = Date.now();
      this.rebuildWorld();
    }
    this.updateCamera(dt);
    if (this.world) this.world.render();
    this.backdrop?.update(now);

    if (this.state === 'scanning' || this.state === 'arming') {
      this.sessionTimer += dt;
      if (this.sessionTimer >= SESSION_CAP_SEC) {
        this.stop();
        return;
      }

      const wall = Date.now();
      const t = this.animTime;

      this.updateDevices(wall);       // heavy estimate — gated internally
      this.updateBeaconVisuals(wall, t);
      this.hud.setCompass(this.headingNow());
      this.updateHUD(wall);           // gated internally
    }
  }

  private headingNow(): number {
    if (this.demoMode && this.demoPose) return this.demoPose.getState().heading;
    return this.orientation.getState().heading;
  }

  // ---------- camera ---------------------------------------------------------

  /**
   * Rebuild the world renderer after a WebGL context loss (native permission
   * dialogs trigger this on mobile). Beacon objects are kept alive by re-parenting
   * their groups into the new beacon layer — no device data is lost.
   */
  private rebuildWorld(): void {
    const oldCanvas = this.world?.renderer?.domElement ?? null;
    try { oldCanvas?.remove(); } catch { /* ignore */ }
    // do NOT dispose() — the scene traverses and would kill beacon geometry/materials
    this.world = null;

    try {
      this.world = new WorldRenderer(this.worldRoot);
    } catch (err) {
      this.world = null;
      try { this.worldRoot.querySelectorAll('canvas').forEach(c => c.remove()); } catch { /* ignore */ }
      console.error('KLAKickers: world rebuild failed —', err);
      this.hud.setFatalError('3D world unavailable (WebGL) — scanning and tracking still work; beacons will not render.');
      try { this.worldRoot.classList.add('no-webgl'); } catch { /* ignore */ }
      return;
    }

    try { this.worldRoot.classList.remove('no-webgl'); } catch { /* ignore */ }

    // re-parent beacon groups into the new layer (they already hold their materials)
    for (const b of this.beacons.values()) {
      if (b.visual) this.world.beaconLayer.add(b.visual.group);
      if (b.unknownRing) this.world.beaconLayer.add(b.unknownRing.group);
    }
    if (this.cameraActive) this.world.setLiveRoom(true);
    this.hud.setFatalError(null);

    try { this.world!.render(); } catch { /* ignore */ }
  }

  private updateCamera(dt: number): void {
    let heading: number, pitch: number, roll: number, px: number, pz: number, bob = 0;

    if (this.demoMode && this.demoPose) {
      this.demoPose.update(dt);
      const st = this.demoPose.getState();
      heading = st.heading;
      pitch = st.pitch;
      roll = st.roll;
      px = st.x;
      pz = st.z;
    } else {
      const st = this.orientation.getState();
      heading = st.heading;
      pitch = st.pitch;
      roll = st.roll;
      px = this.motion.position.x;
      pz = this.motion.position.z;
      bob = this.motion.bobAmount;
    }

    const eyeHeight = 1.45;
    const y = eyeHeight + bob;
    this.world?.setCamera({ x: px, y, z: pz, heading, pitch, roll });
  }

  // ---------- devices ---------------------------------------------------------

  private ensureBeacon(id: string, name: string | null, appearance: number | null, badge: string | null, service: string | null): void {
    if (this.beacons.has(id)) {
      const b = this.beacons.get(id)!;
      // refresh name/badge if better data arrives
      if (name && name !== b.rawName) {
        b.rawName = name;
        b.name = displayNameFor(name);
        b.visual?.setDeviceImage(deviceImageUrl(classifyDevice(name, b.appearance)));
      }
      if (service && !b.badge) b.badge = service;
      return;
    }

    const visual = this.createBeaconVisual();
    const unknownRing = this.createUnknownRing();
    const labelId = `beacon-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    this.labels.ensure(labelId);

    const rawName = name ?? null;
    // AI-rendered image: unnamed devices get the human avatar, named devices
    // get the closest-matching rendered device class (representative, labelled as such).
    visual?.setDeviceImage(rawName ? deviceImageUrl(classifyDevice(rawName, appearance)) : 'devices/avatar-human.png');

    const beacon: Beacon = {
      id,
      rawName,
      name: rawName ? displayNameFor(rawName) : 'Unknown',
      badge,
      appearance,
      estimator: new RssEstimator(48),
      trilat: new Trilateration(),
      lastSeen: Date.now(),
      lastRssi: null,
      lastTx: null,
      visual,
      unknownRing,
      labelId,
      captured: false,
      capturedAt: null,
      capturedDistance: null,
      points: 0,
      distance: null,
      distanceSigma: Infinity,
      confidence: 0,
      position: null,
      bearing: null,
      relBearing: null,
      selected: false,
      txAssumed: true,
    };
    this.beacons.set(id, beacon);

    // discovery effects
    this.world?.pulseAt(this.currentPhoneX(), this.currentPhoneZ());
    this.ambience.discovery();
    try { navigator.vibrate?.(18); } catch { /* not supported */ }
  }

  private removeBeacon(b: Beacon): void {
    b.visual?.dispose();
    b.unknownRing?.dispose();
    this.labels.remove(b.labelId);
  }

  /** Scanner callback. */
  onScanEvent(ad: BleAdvertisement): void {
    if (this.state !== 'scanning') return;
    const service = ad.uuids.length ? serviceName(ad.uuids[0]) : null;
    this.ensureBeacon(ad.deviceId, ad.name ?? ad.deviceName, ad.appearance, service, service);

    const b = this.beacons.get(ad.deviceId);
    if (!b) return;
    b.estimator.add(ad.rssi, ad.txPower, Date.now());
    b.lastSeen = Date.now();
    b.lastRssi = ad.rssi;
    b.lastTx = ad.txPower;
    if (ad.name && ad.name !== b.rawName) {
      b.rawName = ad.name;
      b.name = displayNameFor(ad.name);
      b.visual?.setDeviceImage(deviceImageUrl(classifyDevice(ad.name, b.appearance)));
    }
    // update badge if we have uuids
    if (ad.uuids.length) {
      const known = serviceName(ad.uuids[0]);
      if (known !== 'BLE device') b.badge = known;
    }
  }

  private updateDevices(now: number): void {
    if (now - this.lastBeaconUpdate < TICK_BEACON_MS) return;
    this.lastBeaconUpdate = now;

    const phone = this.currentPhonePosition();
    const h = this.orientation.getState().heading;

    for (const b of this.beacons.values()) {
      // distance estimate
      const est = b.estimator.estimate();
      const rssDist = est.distance;
      b.confidence = est.confidence;
      b.distanceSigma = est.sigma;
      b.txAssumed = est.txAssumed;

      // trilateration (uses phone position history)
      if (rssDist !== null && isFinite(rssDist)) {
        b.trilat.add(phone.x, phone.z, rssDist, est.sigma, now);
      }
      const tr = b.trilat.estimate(phone.x, phone.z, now);
      const positionKnown = tr.status === 'ok';

      if (positionKnown) {
        b.position = { x: tr.x, z: tr.z };
        b.distance = tr.distance;
        b.distanceSigma = isFinite(tr.sigma) ? tr.sigma : est.sigma;
        b.bearing = bearingTo(tr.x, tr.z, phone.x, phone.z);
        b.confidence = Math.max(b.confidence, tr.confidence);
      } else {
        b.position = null;
        b.distance = rssDist ?? null;
        b.distanceSigma = est.sigma;
        b.bearing = null;
        b.confidence = Math.min(b.confidence, 0.4);
      }

      b.relBearing = b.bearing === null ? null : relativeBearing(b.bearing, h);

      // capture check
      if (!b.captured && b.distance !== null && isFinite(b.distance) && b.distance <= CAPTURE_RADIUS_M && now - b.lastSeen < 4000) {
        const precision = b.distance;
        b.captured = true;
        b.capturedAt = now;
        b.capturedDistance = precision;
        b.points = 100 + (precision < 1.5 ? 50 : 0);
        this.score += b.points;
        this.captured++;
        this.world?.pulseAt(phone.x, phone.z);
        this.ambience.chime();
      }

      // long-dead beacons are hidden entirely (the HUD also filters them out)
      if (now - b.lastSeen > 15000) {
        b.visual?.setVisibility(false);
        b.unknownRing?.setVisibility(false);
        this.labels.remove(b.labelId);
      }
    }
  }

  /** Per-frame beacon animation + label projection (cheap — no math). */
  private updateBeaconVisuals(now: number, t: number): void {
    const phone = this.currentPhonePosition();

    for (const b of this.beacons.values()) {
      if (now - b.lastSeen > 15000) continue;

      const positionKnown = b.position !== null;
      if (b.visual && positionKnown && b.position) {
        // smooth-place the group toward the trilaterated position
        const g = b.visual.group.position;
        g.x += (b.position.x - g.x) * 0.18;
        g.z += (b.position.z - g.z) * 0.18;
        b.visual.setVisibility(true);
        b.visual.setUnlocatedMarker(false);
        b.visual.setCaptured(b.captured);
        b.visual.setSelected(b.selected);
        // distance-fade: far beacons stay visible but dim — never pop in at full brightness
        const dist = b.distance ?? Math.hypot(b.position.x - phone.x, b.position.z - phone.z);
        b.visual.setDistanceFade(dist < 14 ? 1 : dist < 40 ? 1 - ((dist - 14) / 26) * 0.55 : 0.35);
        // AR overlay sizing: modest, screen-constant icon — never a blob over the camera
        b.visual.setOverlayScale(Math.min(1.7, Math.max(0.45, dist * 0.30)));
        b.visual.update(phone, t, true);

        const screen = this.world ? this.world.projectToScreen(g.x, 3.3, g.z) : null;
        this.labels.update(b.labelId, {
          name: b.name,
          distance: b.distance,
          distanceSigma: b.distanceSigma,
          bearing: b.bearing,
          relativeBearing: b.relBearing,
          confidence: b.confidence,
          captured: b.captured,
          positionKnown,
          txAssumed: b.txAssumed,
        }, screen);
      } else {
        // Device discovered but NOT located yet (stationary / not enough samples).
        // Show an honest presence marker: no direction is ever invented — the anchor
        // sits at the phone, labelled "locating…", and the ring at the estimate.
        // An unlocated device is honestly "somewhere" — no sprite, no halo, no signal line.
        // The unknown ring (with the estimated range) and the "locating…" reticle/list label
        // carry the state; nothing in-world claims a direction that doesn't exist.
        if (b.visual) {
          b.visual.setUnlocatedMarker(true);
          b.visual.setDistanceFade(0.35);
          b.visual.setVisibility(false);
        }
        if (b.unknownRing && b.distance !== null && now - b.lastSeen < 8000) {
          b.unknownRing.place(phone.x, phone.z);
          b.unknownRing.setRadius(b.distance);
          b.unknownRing.setVisibility(true);
          b.unknownRing.pulse(t);
        } else {
          b.unknownRing?.setVisibility(false);
        }
        this.labels.update(b.labelId, {
          name: b.name,
          distance: b.distance,
          distanceSigma: b.distanceSigma,
          bearing: null,
          relativeBearing: null,
          confidence: b.confidence,
          captured: b.captured,
          positionKnown,
          txAssumed: b.txAssumed,
        }, null);
      }
    }
  }

  private updateHUD(now: number): void {
    if (now - this.lastTickStats < TICK_STATS_MS) return;
    this.lastTickStats = now;

    // sort by distance (closest first, unknown last)
    const rows: DeviceRow[] = [...this.beacons.values()]
      .filter(b => now - b.lastSeen < 15000)
      .sort((a, b) => {
        const da = a.distance ?? Infinity;
        const db = b.distance ?? Infinity;
        return da - db;
      })
      .map(b => ({
        id: b.id,
        name: b.name,
        badge: b.badge,
        rssi: b.lastRssi,
        distance: b.distance,
        distanceSigma: isFinite(b.distanceSigma) ? b.distanceSigma : null,
        confidence: b.confidence,
        bearing: b.bearing,
        relativeBearing: b.relBearing,
        captured: b.captured,
        points: b.points,
        txAssumed: b.txAssumed,
      }));

    this.hud.updateDevices(rows);
    this.hud.setTimer(this.sessionTimer);
    this.hud.setScore(this.score, this.captured);

    // reticle label — show selected device info
    const sel = this.beacons.get(this.selectedId ?? '');
    if (sel) {
      const dist = sel.distance === null ? '—' : sel.distance < 1 ? `${Math.round(sel.distance * 100)}cm` : `${sel.distance.toFixed(1)}m`;
      this.hud.setReticleLabel(sel.captured ? `${sel.name} · CAPTURED`
        : sel.position ? `${sel.name} · ${dist}`
        : `${sel.name} · ${dist} · locating — walk to locate`);
    } else {
      this.hud.setReticleLabel('');
    }
  }

  // ---------- backdrop ------------------------------------------------------

  /** Cycle the backdrop: AUTO → PROCEDURAL → DAY → NIGHT → AUTO… */
  private toggleBackdrop(): void {
    if (!this.backdrop) return;
    const mode = this.backdrop.toggle();
    const label = mode === 'procedural' ? 'PROC' : mode.toUpperCase();
    this.hud.setEnvLabel(label);
  }

  // ---------- helpers -------------------------------------------------------

  private currentPhoneX(): number { return this.currentPhonePosition().x; }
  private currentPhoneZ(): number { return this.currentPhonePosition().z; }

  private currentPhonePosition(): { x: number; z: number } {
    if (this.demoMode && this.demoPose) {
      const s = this.demoPose.getState();
      return { x: s.x, z: s.z };
    }
    const p = this.motion.position;
    return { x: p.x, z: p.z };
  }

  private createBeaconVisual(): BeaconVisual | null {
    if (!this.world) return null;
    try { return new BeaconVisual(this.world.beaconLayer); } catch { return null; }
  }

  private createUnknownRing(): UnknownRing | null {
    if (!this.world) return null;
    try { return new UnknownRing(this.world.beaconLayer); } catch { return null; }
  }

  // ---------- public wiring for main ------------------------------------------

  attachScanner(): void {
    this.scanner.on((ad) => this.onScanEvent(ad));
  }

  get scanningCount(): number { return this.beacons.size; }

  dispose(): void {
    this.scanner.stop();
    window.removeEventListener('devicemotion', this.onDeviceMotion, true);
    this.orientation.detach();
    this.demoPose?.dispose();
    this.stopCamera();
    this.ambience.dispose();
    this.backdrop?.dispose();
    this.world?.dispose();
    this.world = null;
  }
}
