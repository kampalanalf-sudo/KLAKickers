/**
 * Native BLE path for the Capacitor (Android/iOS) build.
 *
 * Uses @capacitor-community/bluetooth-le (official plugin; Android native,
 * iOS native, web fallback via Web Bluetooth). Passive scanning only —
 * never connects to, discovers, or reads any device.
 *
 * Honest behaviour:
 *  - Reports status exactly as the OS/permissions allow.
 *  - Never fabricates advertisements.
 *  - Web Bluetooth remains the path for plain browsers (see ./scanner.ts).
 */

import { Capacitor } from '@capacitor/core';
import { BluetoothLe } from '@capacitor-community/bluetooth-le';
import type { ScanResultInternal, ScanResult } from '@capacitor-community/bluetooth-le';
import type { PluginListenerHandle } from '@capacitor/core';
import type { BleAdvertisement, ScanStatus } from './scanner';

type Listener = (ad: BleAdvertisement) => void;

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

/** TX power of 127 (or otherwise sentinel) means "not reported" (mirrors Web Bluetooth). */
function normalizeTxPower(v: number | null | undefined): number | null {
  if (v === undefined || v === null) return null;
  // 127 (0x7F) is the Web Bluetooth "unknown" sentinel; the plugin passes it through.
  if (v >= 100) return null;
  return v;
}

export class CapacitorBleScanner {
  private status: ScanStatus = 'idle';
  private listeners = new Set<Listener>();
  private handle: PluginListenerHandle | null = null;
  private scanCallback: ((result: ScanResultInternal) => void) | null = null;
  public lastError: string | null = null;

  get supported(): boolean { return isNativePlatform(); }
  get active(): boolean { return this.status === 'scanning'; }
  get lastErrorValue(): string | null { return this.lastError; }

  getStatus(): ScanStatus { return this.status; }

  on(listener: Listener): void { this.listeners.add(listener); }
  off(listener: Listener): void { this.listeners.delete(listener); }

  private emit(ad: BleAdvertisement): void {
    for (const l of this.listeners) {
      try { l(ad); } catch { /* never let a listener break the scan */ }
    }
  }

  private buildAd(result: ScanResultInternal | ScanResult): BleAdvertisement {
    return {
      deviceId: result.device?.deviceId ?? 'unknown',
      deviceName: result.device?.name ?? null,
      name: result.localName ?? result.device?.name ?? null,
      appearance: null, // not exposed by the native plugin
      rssi: result.rssi ?? null,
      txPower: normalizeTxPower(result.txPower ?? undefined),
      uuids: (result.uuids ?? result.device?.uuids ?? [])
        .map(u => String(u).toLowerCase().replace(/^0x/i, '')),
      t: Date.now(),
    };
  }

  async start(): Promise<void> {
    if (this.status === 'scanning') return;
    if (!isNativePlatform()) {
      this.status = 'unsupported';
      return;
    }
    try {
      await BluetoothLe.initialize();
      const enabled = await BluetoothLe.isEnabled();
      if (!(enabled?.value ?? enabled)) {
        // Try to enable (Android: shows the system enable dialog). May be declined.
        try { await BluetoothLe.requestEnable(); } catch { /* user declined */ }
      }

      // allowDuplicates: true — the app keeps a rolling RSSI window and needs
      // every advertisement, not just the first from each device.
      this.scanCallback = (result: ScanResultInternal) => this.emit(this.buildAd(result));
      this.handle = await BluetoothLe.addListener('onScanResult', this.scanCallback);

      await BluetoothLe.requestLEScan({ allowDuplicates: true });
      this.status = 'scanning';
      return;
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      this.lastError = msg;
      if (/permission|denied|not granted|user.*(declin|cancel)|bluetooth/i.test(msg)) {
        this.status = 'denied';
      } else {
        this.status = 'error';
      }
    }
  }

  stop(): void {
    this.scanCallback = null;
    try { this.handle?.remove?.(); } catch { /* ignore */ }
    this.handle = null;
    try { BluetoothLe.stopLEScan(); } catch { /* ignore */ }
    if (this.status === 'scanning') this.status = 'stopped';
  }
}

export type { BleAdvertisement, ScanStatus };
export { isNativePlatform as isNativeBLE };
