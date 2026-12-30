import { SocialPanel } from './social-panel.ts';
/**
 * HUD: start screen, top bar (brand/status/compass/timer/score), device list,
 * reticle, bottom controls, results screen. Vanilla DOM + CSS (see ui/hud.css).
 */

export interface DeviceRow {
  id: string;
  name: string;
  badge: string | null;
  rssi: number | null;
  distance: number | null;
  distanceSigma: number | null;
  confidence: number;
  bearing: number | null;
  relativeBearing: number | null;
  captured: boolean;
  points: number;
  /** True when no beacon txPower was reported (distance is a 0 dBm assumption). */
  txAssumed: boolean;
}

export interface SessionStats {
  durationSec: number;
  discovered: number;
  captured: number;
  score: number;
  bestScore: number;
  meanAccuracyM: number | null;
  meanConfidence: number;
}

export interface HudCallbacks {
  onBegin: () => void;
  onStop: () => void;
  onRecenter: () => void;
  onMute: () => void;
  onDemoToggle: () => void;
  onDemoDone: () => void;
  onSelectDevice: (id: string) => void;
  onRestart: () => void;
  /** Called when the user taps the ENV toggle — cycles AUTO → PROCEDURAL → DAY → NIGHT. */
  onEnvToggle: () => void;
  /** Called when the user taps the camera button — re-request camera permission. */
  onRetryCamera: () => void;
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function cardinalFromBearing(b: number): string {
  return CARDINALS[Math.round((((b % 360) + 360) % 360) / 45) % 8];
}

export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtDistance(d: number | null): string {
  if (d === null || Number.isNaN(d) || !isFinite(d)) return '—';
  if (d < 1) return `${Math.round(d * 100)} cm`;
  if (d < 10) return `${d.toFixed(1)} m`;
  return `${Math.round(d)} m`;
}

export class Hud {
  private socialPanel!: SocialPanel;
  private root: HTMLElement;

  private q(sel: string): HTMLElement {
    return this.root.querySelector(sel) as HTMLElement;
  }

  // start screen
  private startScreen!: HTMLElement;
  private chipsEl!: HTMLElement;
  private beginBtn!: HTMLButtonElement;
  private demoToggleRow!: HTMLElement;
  private demoChipButton!: HTMLButtonElement;
  private demoNote!: HTMLElement;

  // top bar
  private topBar!: HTMLElement;
  private statusChip!: HTMLElement;
  private compassEl!: HTMLElement;
  private compassTicks!: HTMLElement;
  private headingReadout!: HTMLElement;
  private timerEl!: HTMLElement;
  private scoreEl!: HTMLElement;
  private captureEl!: HTMLElement;

  // device list
  private listEl!: HTMLElement;
  private listEmpty!: HTMLElement;
  private selectedId: string | null = null;

  // bottom controls
  private controlsEl!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private recenterBtn!: HTMLButtonElement;
  private demoBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private envBtn!: HTMLButtonElement;
  private camBtn!: HTMLButtonElement;

  // results
  private resultsScreen!: HTMLElement;

  private readonly cb: HudCallbacks;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.cb = callbacks;
    this.build();
  }

  // ---------- construction -------------------------------------------------

  private build(): void {
    this.root.innerHTML = `
      <!-- START SCREEN -->
      <div id="start-screen" class="screen start-screen" data-ui>
        <div class="start-inner">
          <div class="brand-mark">KLA</div>
          <h1 class="title">KLAKICKERS</h1>
          <p class="subtitle">AR Proximity Hunt · BLE world</p>
          <p class="lede">Hold your phone in the camera view. We passively scan Bluetooth&nbsp;LE devices in the room — real devices, real signal — and plot them in a hyper-realistic 3D world with estimated distance, bearing and confidence.</p>
          <div id="fatal-note" class="fatal-note" hidden></div>
          <div id="chips" class="chips">
            <span id="chip-ble" class="chip pending">BLE scan</span>
            <span id="chip-cam" class="chip pending">Camera</span>
            <span id="chip-sensors" class="chip pending">Orientation</span>
          </div>
          <button id="begin-btn" class="btn-primary">Begin Scan</button>
          <div id="demo-row" class="demo-row">
            <button id="demo-toggle" class="btn-ghost">Demo pose</button>
            <span id="demo-note" class="demo-note"></span>
          </div>
          <div class="requirements">
            <p><b>Best on:</b> Android phone + Chrome/Edge (or desktop Chrome/Edge). Web Bluetooth is not available on iOS/Safari.</p>
            <p><b>Requirements:</b> HTTPS/localhost, Bluetooth on, camera &amp; motion permissions allowed.</p>
            <p class="fine">Distance/direction are estimated from RSSI and incremental trilateration — never claimed as exact.</p>
          </div>
        </div>
      </div>

      <!-- TOP BAR -->
      <div id="top-bar" class="hud-top" data-ui hidden>
        <div class="brand-col">
          <div class="brand">KLA<span>K</span>KICKERS</div>
          <div id="status-chip" class="status-chip">STANDBY</div>
        </div>
        <div class="compass-wrap">
          <div id="compass" class="compass">
            <div id="compass-ticks" class="compass-ticks"></div>
            <div class="compass-lens"></div>
            <div class="compass-needle"></div>
          </div>
          <div id="heading-readout" class="heading-readout">N · 0°</div>
        </div>
        <div class="score-col">
          <div class="score-block"><span class="lbl">TIME</span><span id="timer" class="score-val">00:00</span></div>
          <div class="score-block"><span class="lbl">SCORE</span><span id="score" class="score-val">0</span></div>
          <div class="score-block"><span class="lbl">CAPTURED</span><span id="captured" class="score-val">0</span></div>
        </div>
      </div>

      <!-- DEVICE LIST -->
      <aside id="device-list" class="device-list" data-ui hidden>
        <div class="device-list-head">
          <span>Devices</span>
          <span id="device-count" class="count">0</span>
        </div>
        <div id="device-rows" class="device-rows"></div>
        <div id="list-empty" class="list-empty">Scanning for BLE devices…</div>
      </aside>

      <!-- RETICLE -->
      <div id="reticle" class="reticle" hidden>
        <div class="reticle-ring"></div>
        <div class="reticle-dot"></div>
        <div id="reticle-label" class="reticle-label"></div>
      </div>

      <!-- CONTROLS -->
      <div id="controls" class="controls" data-ui hidden>
        <button id="btn-recenter" class="btn-icon" title="Recenter &amp; reset">◈</button>
        <button id="btn-demo" class="btn-icon" title="Toggle demo pose (desktop)">✥</button>
        <button id="btn-cam" class="btn-icon" title="Retry camera (retry permission)">◎</button>
        <button id="btn-env" class="btn-icon" title="Environment: cycle AUTO → PROCEDURAL → DAY → NIGHT">🌆</button>
        <button id="btn-mute" class="btn-icon" title="Mute">◉</button>
        <button id="btn-social" class="btn-icon" title="Social">✦</button>
        <button id="btn-stop" class="btn-icon btn-stop" title="Stop scan">■</button>
      </div>

      <!-- RESULTS SCREEN -->
      <div id="results-screen" class="screen results-screen" data-ui hidden>
        <div class="results-inner">
          <h2 class="result-title">SCAN COMPLETE</h2>
          <p class="result-sub">Session summary</p>
          <div id="results-grid" class="results-grid"></div>
          <button id="results-again" class="btn-primary">Scan again</button>
        </div>
      </div>
    `;

    this.startScreen = this.root.querySelector('#start-screen')!;
    this.beginBtn = this.root.querySelector('#begin-btn')!;
    this.chipsEl = this.root.querySelector('#chips')!;
    this.demoToggleRow = this.root.querySelector('#demo-row')!;
    this.demoChipButton = this.root.querySelector('#demo-toggle')!;
    this.demoNote = this.root.querySelector('#demo-note')!;

    this.topBar = this.root.querySelector('#top-bar')!;
    this.statusChip = this.root.querySelector('#status-chip')!;
    this.compassEl = this.root.querySelector('#compass')!;
    this.compassTicks = this.root.querySelector('#compass-ticks')!;
    this.headingReadout = this.root.querySelector('#heading-readout')!;
    this.timerEl = this.root.querySelector('#timer')!;
    this.scoreEl = this.root.querySelector('#score')!;
    this.captureEl = this.root.querySelector('#captured')!;
    this.socialPanel = new SocialPanel(this.root);

    this.listEl = this.root.querySelector('#device-list')!;
    this.listEmpty = this.root.querySelector('#list-empty')!;
    this.listEl.querySelector('#device-rows');
    this.listRows = this.listEl.querySelector('#device-rows') as HTMLElement;

    this.controlsEl = this.root.querySelector('#controls')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.recenterBtn = this.root.querySelector('#btn-recenter')!;
    this.demoBtn = this.root.querySelector('#btn-demo')!;
    this.stopBtn = this.root.querySelector('#btn-stop')!;
    this.envBtn = this.root.querySelector('#btn-env')!;
    this.camBtn = this.root.querySelector('#btn-cam')!;

    this.resultsScreen = this.root.querySelector('#results-screen')!;

    this.beginBtn.addEventListener('click', () => this.cb.onBegin());
    this.demoChipButton.addEventListener('click', () => this.cb.onDemoToggle());
    this.recenterBtn.addEventListener('click', () => this.cb.onRecenter());
    this.demoBtn.addEventListener('click', () => this.cb.onDemoToggle());
    this.muteBtn.addEventListener('click', () => this.cb.onMute());
    this.stopBtn.addEventListener('click', () => this.cb.onStop());
    this.envBtn.addEventListener('click', () => this.cb.onEnvToggle());
    this.camBtn.addEventListener('click', () => this.cb.onRetryCamera());
    this.root.querySelector('#results-again')!.addEventListener('click', () => this.cb.onRestart());

    // Build compass tick strips, three copies for seamless wrap.
    const pxPerDeg = 2.4;
    const ticks: string[] = [];
    for (let copy = 0; copy < 3; copy++) {
      for (let deg = 0; deg < 360; deg += 15) {
        const isMajor = deg % 45 === 0;
        const name = isMajor ? CARDINALS[deg / 45] : '';
        ticks.push(`<div class="tick ${isMajor ? 'major' : ''}" style="left:${(copy * 360 + deg) * pxPerDeg}px">${name}</div>`);
      }
    }
    this.compassTicks.innerHTML = ticks.join('');
    this.compassTicks.style.width = `${3 * 360 * pxPerDeg}px`;
  }

  private listRows!: HTMLElement;

  // ---------- setters ------------------------------------------------------

  showStart(): void {
    this.startScreen.hidden = false;
    this.topBar.hidden = true;
    this.controlsEl.hidden = true;
    this.listEl.hidden = true;
    this.resultsScreen.hidden = true;
    this.q('#reticle').hidden = true;
  }

  showHUD(): void {
    this.startScreen.hidden = true;
    this.resultsScreen.hidden = true;
    this.topBar.hidden = false;
    this.controlsEl.hidden = false;
    this.listEl.hidden = false;
    this.q('#reticle').hidden = false;
  }

  hideResults(): void {
    this.resultsScreen.hidden = true;
  }

  setScanStatus(text: string): void { this.statusChip.textContent = text; }

  setChips(ble: 'pending' | 'ok' | 'off' | 'warn', cam: 'pending' | 'ok' | 'off' | 'warn', sensors: 'pending' | 'ok' | 'off' | 'warn'): void {
    const set = (id: string, v: string) => {
      const el = this.root.querySelector(id) as HTMLElement;
      el.className = `chip ${v}`;
      el.textContent = id === '#chip-ble' ? 'BLE scan' : id === '#chip-cam' ? 'Camera' : 'Orientation';
      el.title = { ok: 'active', warn: 'degraded', off: 'unavailable', pending: 'checking…' }[v] ?? '';
    };
    set('#chip-ble', ble);
    set('#chip-cam', cam);
    set('#chip-sensors', sensors);
  }

  setFatalError(msg: string | null): void {
    const el = this.root.querySelector('#fatal-note') as HTMLElement | null;
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = msg;
    el.hidden = false;
  }

  setDemoVisible(visible: boolean): void {
    this.demoToggleRow.hidden = !visible;
    this.demoBtn.style.display = visible ? '' : 'none';
  }

  setDemoActive(active: boolean): void {
    this.demoBtn.classList.toggle('is-active', active);
    this.demoChipButton.classList.toggle('is-active', active);
    this.demoNote.textContent = active ? 'Demo pose ON — you are controlling the phone' : '';
  }

  setTimer(sec: number): void { this.timerEl.textContent = formatTime(sec); }

  setScore(score: number, captured: number): void {
    this.scoreEl.textContent = String(score);
    this.captureEl.textContent = String(captured);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '◌' : '◉';
    this.muteBtn.classList.toggle('is-active', !muted);
    this.muteBtn.title = muted ? 'Unmute' : 'Mute';
  }

  setCompass(heading: number): void {
    const pxPerDeg = 2.4;
    const h = ((heading % 360) + 360) % 360;
    // center the heading tick inside the 240px lens (copy 1)
    this.compassTicks.style.transform = `translateX(${120 - (360 + h) * pxPerDeg}px)`;
    this.headingReadout.textContent = `${cardinalFromBearing(h)} · ${Math.round(h)}°`;
  }

  /** Reflect the active backdrop mode on the ENV button. */
  setEnvLabel(modeLabel: string): void {
    this.envBtn.textContent = modeLabel;
  }

  setReticleLabel(text: string): void {
    const el = this.q('#reticle-label');
    el.textContent = text;
    el.style.opacity = text ? '1' : '0';
  }

  setSelected(id: string | null): void {
    this.selectedId = id;
    for (const row of this.listRows.querySelectorAll('.device-row')) {
      row.classList.toggle('selected', (row as HTMLElement).dataset.id === id);
    }
  }

  selectDevice(id: string | null): void { this.setSelected(id); }

  updateDevices(rows: DeviceRow[]): void {
    const prev = new Map(Array.from(this.listRows.querySelectorAll('.device-row')).map(r => [r.getAttribute('data-id')!, r]));
    const seen = new Set<string>();

    rows.forEach((row, i) => {
      seen.add(row.id);
      let el = prev.get(row.id) as HTMLElement | undefined;
      if (!el) {
        el = document.createElement('button');
        el.className = 'device-row';
        el.dataset.id = row.id;
        el.addEventListener('click', () => this.cb.onSelectDevice(row.id));
        this.listRows.appendChild(el);
      }
      const bearingTxt = row.bearing === null || Number.isNaN(row.bearing)
        ? '—'
        : `${cardinalFromBearing(row.bearing)} ${Math.round(row.bearing)}°`;
      const relTxt = row.relativeBearing === null || Number.isNaN(row.relativeBearing)
        ? ''
        : `· ${row.relativeBearing >= 0 ? 'R' : 'L'}${Math.abs(Math.round(row.relativeBearing))}°`;
      el.classList.toggle('captured', row.captured);
      const sigmaTxt = row.distanceSigma !== null && row.distanceSigma > 0.15
        ? `± ${fmtDistance(row.distanceSigma)}`
        : '';
      el.innerHTML = `
        <span class="row-sig">${this.sigBars(row.rssi)}</span>
        <span class="row-main">
          <span class="row-name">${esc(row.name)}${row.txAssumed ? '<em class="row-est">EST</em>' : ''}</span>
          <span class="row-sub">${escapeHtml(row.badge ?? serviceBadge(row.rssi))}${row.captured ? ' <em class="captured-tag">CAPTURED</em>' : ''}</span>
        </span>
        <span class="row-dist">${fmtDistance(row.distance)}${sigmaTxt ? ` <i class="row-sigma">${sigmaTxt}</i>` : ''}</span>
        <span class="row-bearing">${bearingTxt}${relTxt}</span>
        <span class="dot ${row.confidence >= 0.66 ? 'hi' : row.confidence >= 0.4 ? 'mid' : 'lo'}"></span>
      `;
      el.style.order = String(i);
    });

    // remove stale rows
    for (const [id, el] of prev) {
      if (!seen.has(id)) (el as HTMLElement).remove();
    }

    this.listEmpty.hidden = rows.length > 0;
    this.q('#device-count').textContent = String(rows.length);

    if (this.selectedId && !seen.has(this.selectedId)) this.setSelected(null);
    // restore selected
    if (this.selectedId) {
      const el = this.listRows.querySelector(`[data-id="${this.selectedId}"]`);
      el?.classList.add('selected');
    }
  }

  showResults(stats: SessionStats): void {
    const grid = this.q('#results-grid');
    grid.innerHTML = `
      <div class="result-cell"><span class="result-val">${formatTime(stats.durationSec)}</span><span class="result-lbl">Duration</span></div>
      <div class="result-cell"><span class="result-val">${stats.discovered}</span><span class="result-lbl">Devices found</span></div>
      <div class="result-cell"><span class="result-val">${stats.captured}</span><span class="result-lbl">Captured</span></div>
      <div class="result-cell"><span class="result-val">${stats.score}</span><span class="result-lbl">Score</span></div>
      <div class="result-cell"><span class="result-val">${stats.meanAccuracyM === null ? '—' : stats.meanAccuracyM.toFixed(2) + ' m'}</span><span class="result-lbl">Avg accuracy</span></div>
      <div class="result-cell"><span class="result-val">${Math.round(stats.meanConfidence * 100)}%</span><span class="result-lbl">Confidence</span></div>
      <div class="result-cell result-cell-wide"><span class="result-val">${stats.bestScore}</span><span class="result-lbl">Best score</span></div>
    `;
    this.resultsScreen.hidden = false;
    const top = this.topBar;
    top.hidden = true;
    this.controlsEl.hidden = true;
    this.listEl.hidden = true;
    this.q('#reticle').hidden = true;
  }

  private sigBars(rssi: number | null): string {
    if (rssi === null) return '<span class="sig s0">·</span>';
    const bars = rssi >= -60 ? 4 : rssi >= -70 ? 3 : rssi >= -80 ? 2 : rssi >= -90 ? 1 : 0;
    return `<span class="sig s${bars}">${'▮'.repeat(Math.max(bars, 1))}</span>`;
  }
}

function serviceBadge(rssi: number | null): string {
  void rssi;
  return 'BLE device';
}

function esc(s: string): string {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);
}
function escapeHtml(s: string): string { return esc(s); }
