/**
 * Scan tuning — proxicore.site methodology (path-loss exponent + reference
 * RSSI at 1 m), exposed as knobs instead of hardcoded constants.
 *
 * Path-loss exponent n: 2.0 = open air · 2.9 (default; proxicore.site's
 * default) · 4.0 = heavy walls.
 * Reference RSSI at 1 m (-59 dBm, SIG/Google-ish): used ONLY when the
 * advertisement does not report txPower. When the ad reports txPower, the
 * device-reported value is used directly.
 *
 * No detection threshold — every advertisement is processed (proxicore's
 * default -80 dBm cutoff is intentionally NOT applied).
 */

export const DEFAULT_PATH_LOSS_EXPONENT = 2.9;
export const MIN_PATH_LOSS_EXPONENT = 2.0;
export const MAX_PATH_LOSS_EXPONENT = 4.0;

/** SIG/Google-ish 1 m reference — used only when txPower is not reported. */
export const DEFAULT_REFERENCE_RSSI_1M = -59;
