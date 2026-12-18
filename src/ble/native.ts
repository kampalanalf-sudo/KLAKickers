/**
 * Platform-aware scanner factory.
 *
 * In the Capacitor (Android/iOS) build we use the native BLE plugin —
 * Web Bluetooth is not reliably available in the WebView. In plain browsers
 * we keep the existing Web Bluetooth scanner. Both implement the same
 * minimal contract the Game layer relies on.
 */

import { CapacitorBleScanner, isNativePlatform } from './capacitor-ble';
import { BleScanner } from './scanner';
import type { BleAdvertisement } from './scanner';
import type { ScanStatus } from './scanner';

export interface Scanner {
  status: ScanStatus;
  lastError: string | null;
  active: boolean;
  on(listener: (ad: BleAdvertisement) => void): void;
  off(listener: (ad: BleAdvertisement) => void): void;
  start(): Promise<void>;
  stop(): void;
}

class NativeScannerWrapper implements Scanner {
  private inner = new CapacitorBleScanner();
  get status(): ScanStatus { return this.inner.getStatus(); }
  set status(_v: ScanStatus) { /* not used */ }
  get lastError(): string | null { return this.inner.lastErrorValue; }
  set lastError(_v: string | null) { /* not used */ }
  get active(): boolean { return this.inner.active; }
  on(listener: (ad: BleAdvertisement) => void): void { this.inner.on(listener); }
  off(listener: (ad: BleAdvertisement) => void): void { this.inner.off(listener); }
  start(): Promise<void> { return this.inner.start(); }
  stop(): void { this.inner.stop(); }
}

class BrowserScannerWrapper implements Scanner {
  private inner = new BleScanner();
  get status(): ScanStatus { return this.inner.status; }
  set status(_v: ScanStatus) { /* not used */ }
  get lastError(): string | null { return this.inner.lastError; }
  set lastError(_v: string | null) { /* not used */ }
  get active(): boolean { return this.inner.active; }
  on(listener: (ad: BleAdvertisement) => void): void { this.inner.on(listener); }
  off(listener: (ad: BleAdvertisement) => void): void { this.inner.off(listener); }
  start(): Promise<void> { return this.inner.start(); }
  stop(): void { this.inner.stop(); }
}

export function createScanner(): Scanner {
  if (isNativePlatform()) return new NativeScannerWrapper();
  return new BrowserScannerWrapper();
}

export { isNativePlatform };
