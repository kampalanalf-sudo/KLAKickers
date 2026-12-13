///////////////////////////////////////////////////////////////////////////////
// KLAKickers — BLE scanner (core logic; real advertisements only, never synthetic).
//
// Design matches the web app: passive scanning observes advertisements (name,
// id, RSSI, TX power, service UUIDs). Nothing connects to or reads devices.
//
// HONEST LIMIT: a native BLE plugin (Android/iOS) is required for live scans.
// The scaffold is authored without a device — see README.md for the exact
// wiring. When no plugin is present the scanner reports unavailable — it never
// fabricates devices.
///////////////////////////////////////////////////////////////////////////////

using System;
using System.Collections.Generic;

namespace KLAKickers.Ble
{
    public enum BleStatus
    {
        Idle,
        Scanning,
        Stopped,
        Unsupported,
        Denied,
        NoDevice,
        Error,
    }

    public sealed class BleAdvertisement
    {
        public string DeviceId;
        public string DeviceName;
        public string Name;
        public int? Appearance;
        public float? Rssi;
        public float? TxPower;
        public List<string> Uuids;
        public float T;

        public BleAdvertisement(string deviceId, string deviceName, string name,
            int? appearance, float? rssi, float? txPower, List<string> uuids, float t)
        {
            DeviceId = deviceId;
            DeviceName = deviceName;
            Name = name;
            Appearance = appearance;
            Rssi = rssi;
            TxPower = txPower;
            Uuids = uuids ?? new List<string>();
            T = t;
        }
    }

    /// <summary>Native plugin contract; a device/platform plugin implements this.</summary>
    public interface IBleScanPlugin
    {
        bool IsAvailable { get; }
        string PlatformName { get; }
        bool Start();
        void Stop();
        event Action<BleAdvertisement> Advertisement;
    }

    public static class BleKnownServices
    {
        static readonly Dictionary<string, string> table = new Dictionary<string, string>
        {
            {"1800", "Generic Access"}, {"1801", "Generic Attribute"}, {"1802", "Battery"},
            {"1803", "Heart Rate"}, {"1806", "Distance"}, {"1809", "Health Thermometer"},
            {"180a", "Device Information"}, {"180c", "Phone Alert Status"},
            {"180d", "Heart Rate"}, {"180e", "Current Time"}, {"180f", "Battery"},
            {"1810", "Blood Pressure"}, {"1812", "Human Interface Device"},
            {"1814", "Blood Pressure"}, {"1816", "Cycling Speed & Cadence"},
            {"1818", "Cycling Power"}, {"181a", "Alert Notification"}, {"181d", "Link Loss"},
        };

        public static string Resolve(string uuid)
        {
            if (string.IsNullOrEmpty(uuid)) return "BLE device";
            var key = uuid.ToLowerInvariant().Replace("0x", "");
            if (table.TryGetValue(key, out var name)) return name;
            if (key.Length == 4)
                return "Service 0x" + key.ToUpperInvariant();
            return "UUID " + key.Substring(0, Math.Min(8, key.Length));
        }
    }

    /// <summary>
    /// Thin orchestration layer around the platform plugin so the game can drive
    /// scan state honestly. Pure logic; the plugin only reports advertisements.
    /// </summary>
    public class BleScanner
    {
        private IBleScanPlugin plugin;

        public BleStatus Status { get; private set; } = BleStatus.Idle;
        public string LastError { get; private set; }
        public event Action<BleAdvertisement> Advertisement;

        /// <param name="nativePlugin">
        /// Pass null (or one whose IsAvailable is false) when BLE is unavailable —
        /// the scanner reports that honestly and never fabricates devices.
        /// </param>
        public BleScanner(IBleScanPlugin nativePlugin)
        {
            plugin = nativePlugin;
            if (plugin == null || !plugin.IsAvailable)
            {
                Status = BleStatus.Unsupported;
                plugin = null;
                return;
            }
            plugin.Advertisement += OnNativeAdvertisement;
            Status = BleStatus.Idle;
        }

        private void OnNativeAdvertisement(BleAdvertisement ad) => Advertisement?.Invoke(ad);

        public void Start()
        {
            if (Status == BleStatus.Scanning) return;
            if (plugin == null)
            {
                Status = BleStatus.Unsupported;
                return;
            }
            try
            {
                plugin.Advertisement += OnNativeAdvertisement;
                bool ok = plugin.Start();
                Status = ok ? BleStatus.Scanning : BleStatus.Error;
                if (!ok) LastError = "Native scanner failed to start";
            }
            catch (Exception e)
            {
                Status = BleStatus.Error;
                LastError = e.Message;
            }
        }

        public void Stop()
        {
            if (plugin != null)
            {
                try { plugin.Stop(); } catch { }
                plugin.Advertisement -= OnNativeAdvertisement;
                // keep plugin for a possible restart
            }
            if (Status == BleStatus.Scanning) Status = BleStatus.Stopped;
        }

        /// <summary>True when a real scan is running.</summary>
        public bool Active => Status == BleStatus.Scanning;
    }
}
