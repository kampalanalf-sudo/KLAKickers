/**
 * Passive BLE scanning wrapper.
 *
 * Strategy (in order):
 *   1. navigator.bluetooth.requestLEScan(...)  — passive, no per-device picker.
 *   2. Per-device fallback: requestDevice({ acceptAllDevices: true }) + device.watchAdvertisements()
 *
 * Neither connects to nor reads from any device — it purely observes advertisements.
 * Results: name, id, RSSI, TX power, appearance, service UUIDs.
 */

export interface BleAdvertisement {
  deviceId: string;
  deviceName: string | null;
  name: string | null;
  appearance: number | null;
  rssi: number | null;
  txPower: number | null;
  uuids: string[];
  t: number;
}

export type ScanStatus =
  | 'idle'
  | 'scanning'
  | 'stopped'
  | 'unsupported'
  | 'denied'
  | 'no-device'
  | 'error';

type Listener = (ad: BleAdvertisement) => void;

const KNOWN_SERVICES: Record<string, string> = {
  '0x1800': 'Generic Access',
  '0x1801': 'Generic Attribute',
  '0x1802': 'Battery',
  '0x1803': 'Heart Rate',
  '0x1806': 'Distance',
  '0x1809': 'Health Thermometer',
  '0x180A': 'Device Information',
  '0x180C': 'Phone Alert Status',
  '0x180d': 'Heart Rate',
  '0x180e': 'Current Time Service',
  '0x180F': 'Battery',
  '0x1810': 'Blood Pressure',
  '0x1812': 'Human Interface Device',
  '0x1814': 'Blood Pressure',
  '0x1816': 'Cycling Speed & Cadence',
  '0x1818': 'Cycling Power',
  '0x181A': 'Alert Notification',
  '0x181D': 'Link Loss',
};

function normalizeUuid(u: number | string): string {
  return String(u).toLowerCase().replace(/^0x/i, '').replace(/^"|"$/g, '');
}

export function serviceName(uuid: number | string): string {
  const key = normalizeUuid(uuid);
  if (KNOWN_SERVICES['0x' + key]) return KNOWN_SERVICES['0x' + key];
  if (KNOWN_SERVICES[key]) return KNOWN_SERVICES[key];
  if (/^[0-9a-f]{4}$/.test(key)) return `Service 0x${key.toUpperCase()}`;
  return `UUID ${key.slice(0, 8)}`;
}

export class BleScanner {
  private scan: BluetoothLEScan | null = null;
  private deviceWatcher: BluetoothDevice | null = null;
  private onAd = (e: Event) => {
    const evt = e as unknown as BluetoothAdvertisingEvent;
    this.emit({
      deviceId: evt.device?.id ?? 'unknown',
      deviceName: evt.device?.name ?? null,
      name: evt.name ?? null,
      appearance: evt.appearance ?? null,
      rssi: evt.rssi ?? null,
      txPower: evt.txPower ?? null,
      uuids: Array.isArray(evt.uuids) ? evt.uuids.map(normalizeUuid) : [],
      t: Date.now(),
    });
  };

  public status: ScanStatus = 'idle';
  private listeners = new Set<Listener>();

  on(listener: Listener): void { this.listeners.add(listener); }
  off(listener: Listener): void { this.listeners.delete(listener); }

  private emit(ad: BleAdvertisement): void {
    for (const l of this.listeners) {
      try { l(ad); } catch { /* never let a listener break the scan */ }
    }
  }

  /** True when this browser exposes Web Bluetooth scanning. */
  get supported(): boolean {
    return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
  }

  /**
   * Begin passive scanning. Resolves when scanning has started; throws otherwise.
   * Uses the experimental LE scan path first; falls back to a per-device picker
   * (which requires user gesture + a picker dialog) when unavailable.
   */
  async start(): Promise<void> {
    if (this.status === 'scanning') return;
    if (!this.supported) {
      this.status = 'unsupported';
      return;
    }

    // --- Path 1: passive LE scan (Chrome, experimental) -------------------
    if (typeof (navigator.bluetooth as any).requestLEScan === 'function') {
      try {
        const scan = await (navigator.bluetooth as any).requestLEScan({
          acceptAllAdvertisements: true,
          keepRepeatedDevices: true,
        });
        this.scan = scan;
        this.status = 'scanning';
        navigator.bluetooth.addEventListener('advertisementreceived', this.onAd);
        return;
      } catch (err: any) {
        // Denied → straight to denied status, don't fall through.
        if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
          this.status = 'denied';
          this.lastError = err?.message ?? String(err);
          return;
        }
        // Unsupported / experimental flag off → try per-device watcher fallback.
        this.lastError = err?.message ?? String(err);
      }
    }

    // --- Path 2: per-device watchAdvertisements (picker-based) -------------
    try {
      const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true });
      if (!device) {
        this.status = 'no-device';
        return;
      }
      this.deviceWatcher = device;
      device.addEventListener('advertisementreceived', this.onAd as EventListener);
      if (typeof (device as any).watchAdvertisements === 'function') {
        await (device as any).watchAdvertisements();
      }
      this.status = 'scanning';
      return;
    } catch (err: any) {
      this.status = err?.name === 'NotAllowedError' ? 'denied' : 'error';
      this.lastError = err?.message ?? String(err);
      if (this.status === 'denied') return;
      // keep the error status; caller will surface the message.
    }
  }

  public lastError: string | null = null;

  stop(): void {
    try { navigator.bluetooth.removeEventListener('advertisementreceived', this.onAd as EventListener); } catch { /* ignore */ }
    try { this.deviceWatcher?.removeEventListener('advertisementreceived', this.onAd as EventListener); } catch { /* ignore */ }
    this.deviceWatcher = null;
    try { this.scan?.stop(); } catch { /* ignore */ }
    this.scan = null;
    if (this.status === 'scanning') this.status = 'stopped';
  }

  get active(): boolean { return this.status === 'scanning'; }
}
