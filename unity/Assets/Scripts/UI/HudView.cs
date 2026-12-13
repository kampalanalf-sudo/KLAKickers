///////////////////////////////////////////////////////////////////////////////
// KLAKickers — minimal uGUI HUD (scaffold).
//
// Functional, runtime-built interface for the full game state machine.
// NOT pixel-equivalent to the web HUD; it is a real, honest stand-in.
// No images: primitives, Text and colored panels only.
///////////////////////////////////////////////////////////////////////////////

using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using KLAKickers.Core;

namespace KLAKickers.UI
{
    public sealed class DeviceRowData
    {
        public string Id;
        public string Name;
        public string Badge;
        public float? Rssi;
        public float? Distance;
        public float Confidence;
        public bool Captured;
        public float Bearing;           // compass degrees
        public float RelativeBearing;  // relative degrees (0 = ahead)
        public int Points;
    }

    public sealed class HudView : MonoBehaviour
    {
        // overlays
        private GameObject startRoot;
        private GameObject resultsRoot;
        // top bar
        private GameObject topBar;
        private Text statusText, headingText, timerText, scoreText, capturedText;
        // device list
        private GameObject listRoot;
        private Text listEmpty;
        private readonly List<Text> rows = new List<Text>();
        // reticle
        private GameObject reticleRoot;
        private Text reticleText;
        // controls
        private GameObject controlsRoot;
        // start / results buttons
        private Button beginBtn;
        private Button againBtn;
        // results
        private readonly List<(Text value, Text label)> resultCells = new List<(Text, Text)>();
        // fatal note
        private GameObject fatalPanel;
        private Text fatalText;
        private Button stopBtn;
        private Button recenterBtn;

        public Action OnBegin;
        public Action OnStop;
        public Action OnRecenter;
        public Action OnRestart;

        // ---------------------------------------------------------------- build

        public void Build()
        {
            var canvasGo = new GameObject("HudCanvas", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            canvasGo.transform.SetParent(transform, false);
            canvasGo.SetActive(true);
            var canvas = canvasGo.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = canvasGo.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1280f, 720f);
            scaler.matchWidthOrHeight = 0.5f;

            // ---------- START ----------
            startRoot = MakeOverlay(canvasGo.transform, "StartScreen");
            MakeText(startRoot.transform, "Title", "KLA KICKERS", 42, new Color(0.9f, 0.95f, 1f), TextAnchor.MiddleCenter, new Vector2(0f, 160f), new Vector2(560f, 64f));
            MakeText(startRoot.transform, "Subtitle", "A hyper-realistic AR proximity hunt", 16, new Color(0.65f, 0.85f, 1f), TextAnchor.MiddleCenter, new Vector2(0f, 105f), new Vector2(560f, 30f));
            MakeText(startRoot.transform, "Lede", "Hold your phone up. Live BLE devices — real signal —", 13, new Color(0.75f, 0.8f, 0.9f), TextAnchor.MiddleCenter, new Vector2(0f, 50f), new Vector2(520f, 56f));

            fatalPanel = new GameObject("FatalNote", typeof(RectTransform), typeof(Image));
            fatalPanel.transform.SetParent(startRoot.transform, false);
            var fatalRt = fatalPanel.GetComponent<RectTransform>();
            fatalRt.anchorMin = new Vector2(0.5f, 0.5f);
            fatalRt.anchorMax = new Vector2(0.5f, 0.5f);
            fatalRt.sizeDelta = new Vector2(460f, 52f);
            fatalRt.anchoredPosition = new Vector2(0f, -10f);
            var fatalImg = fatalPanel.GetComponent<Image>();
            fatalImg.color = new Color(0.22f, 0.12f, 0.05f, 0.92f);
            fatalText = MakeText(fatalPanel.transform, "Fatal", "", 12, new Color(1f, 0.77f, 0.42f), TextAnchor.MiddleCenter, Vector2.zero, new Vector2(430f, 44f));

            beginBtn = MakeButton(startRoot.transform, "Begin", "BEGIN SCAN", new Vector2(0f, -60f));
            beginBtn.onClick.AddListener(() => OnBegin?.Invoke());

            // ---------- TOP BAR ----------
            topBar = new GameObject("TopBar", typeof(RectTransform), typeof(Image));
            topBar.transform.SetParent(canvasGo.transform, false);
            var topRt = topBar.GetComponent<RectTransform>();
            topRt.anchorMin = new Vector2(0f, 1f); topRt.anchorMax = new Vector2(1f, 1f);
            topRt.offsetMin = new Vector2(0f, -64f); topRt.offsetMax = Vector2.zero;
            topBar.GetComponent<Image>().color = new Color(0.05f, 0.06f, 0.15f, 0.78f);

            statusText = MakeText(topBar.transform, "Status", "STANDBY", 13, new Color(0.43f, 0.89f, 1f), TextAnchor.MiddleLeft, new Vector2(-110f, 0f), new Vector2(220f, 32f));
            headingText = MakeText(topBar.transform, "Heading", "N · 0°", 13, Color.white, TextAnchor.MiddleCenter, new Vector2(-40f, 0f), new Vector2(200f, 32f));
            timerText = MakeText(topBar.transform, "Timer", "00:00", 15, Color.white, TextAnchor.MiddleCenter, new Vector2(330f, 0f), new Vector2(160f, 32f));
            scoreText = MakeText(topBar.transform, "Score", "0", 16, new Color(0.43f, 0.89f, 1f), TextAnchor.MiddleCenter, new Vector2(480f, 0f), new Vector2(110f, 32f));
            capturedText = MakeText(topBar.transform, "Captured", "0", 16, new Color(0.43f, 0.89f, 1f), TextAnchor.MiddleCenter, new Vector2(590f, 0f), new Vector2(110f, 32f));

            // ---------- DEVICE LIST ----------
            listRoot = new GameObject("DeviceList", typeof(RectTransform), typeof(Image));
            listRoot.transform.SetParent(canvasGo.transform, false);
            var listRt = listRoot.GetComponent<RectTransform>();
            listRt.anchorMin = new Vector2(0f, 0f); listRt.anchorMax = new Vector2(0f, 1f);
            listRt.pivot = new Vector2(0f, 1f);
            listRt.offsetMin = new Vector2(8f, -564f); listRt.offsetMax = new Vector2(340f, -64f);
            listRoot.GetComponent<Image>().color = new Color(0.05f, 0.06f, 0.15f, 0.72f);

            listEmpty = MakeText(listRoot.transform, "Empty", "Scanning for BLE devices…", 12, new Color(0.6f, 0.65f, 0.75f), TextAnchor.UpperCenter, new Vector2(0f, -30f), new Vector2(300f, 40f));

            for (int i = 0; i < 8; i++)
            {
                var rowGo = new GameObject("Row" + i, typeof(RectTransform), typeof(Text));
                rowGo.transform.SetParent(listRoot.transform, false);
                var rt = rowGo.GetComponent<RectTransform>();
                rt.anchorMin = new Vector2(0f, 1f); rt.anchorMax = new Vector2(1f, 1f);
                rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
                rt.sizeDelta = new Vector2(0f, 30f);
                rt.anchoredPosition = new Vector2(0f, -36f - i * 32f);
                var t = rowGo.GetComponent<Text>();
                t.fontSize = 11;
                t.color = Color.white;
                t.alignment = TextAnchor.MiddleLeft;
                t.font = null; // Unity falls back to the built-in font
                t.gameObject.SetActive(false);
                rows.Add(t);
            }

            // ---------- RETICLE ----------
            reticleRoot = new GameObject("Reticle", typeof(RectTransform));
            reticleRoot.transform.SetParent(canvasGo.transform, false);
            var retRt = reticleRoot.GetComponent<RectTransform>();
            retRt.anchorMin = new Vector2(0.5f, 0.5f); retRt.anchorMax = new Vector2(0.5f, 0.5f);
            retRt.sizeDelta = new Vector2(420f, 20f);
            retRt.anchoredPosition = new Vector2(0f, -80f);
            reticleText = MakeText(reticleRoot.transform, "ReticleLabel", "", 12, new Color(0.43f, 0.89f, 1f), TextAnchor.MiddleCenter, Vector2.zero, new Vector2(420f, 24f));

            // ---------- CONTROLS ----------
            controlsRoot = new GameObject("Controls", typeof(RectTransform));
            controlsRoot.transform.SetParent(canvasGo.transform, false);
            var ctrlRt = controlsRoot.GetComponent<RectTransform>();
            ctrlRt.anchorMin = new Vector2(0.5f, 0f); ctrlRt.anchorMax = new Vector2(0.5f, 0f);
            ctrlRt.sizeDelta = new Vector2(360f, 60f);
            ctrlRt.anchoredPosition = new Vector2(0f, 30f);

            stopBtn = MakeButton(controlsRoot.transform, "Stop", "STOP", new Vector2(-110f, 0f), new Color(0.35f, 0.14f, 0.16f, 0.9f));
            stopBtn.onClick.AddListener(() => OnStop?.Invoke());
            recenterBtn = MakeButton(controlsRoot.transform, "Recenter", "◈ RECENTER", new Vector2(110f, 0f), new Color(0.14f, 0.22f, 0.30f, 0.9f));
            recenterBtn.onClick.AddListener(() => OnRecenter?.Invoke());

            // ---------- RESULTS ----------
            resultsRoot = MakeOverlay(canvasGo.transform, "ResultsScreen");
            resultsRoot.SetActive(false);
            MakeText(resultsRoot.transform, "Title", "SCAN COMPLETE", 30, Color.white, TextAnchor.MiddleCenter, new Vector2(0f, 150f), new Vector2(480f, 48f));
            MakeText(resultsRoot.transform, "Subtitle", "Session summary", 13, new Color(1f, 0.77f, 0.42f), TextAnchor.MiddleCenter, new Vector2(0f, 118f), new Vector2(360f, 26f));

            var cellLabels = new[] { "Duration", "Found", "Captured", "Score", "Accuracy", "Confidence", "Best" };
            var positions = new[] {
                new Vector2(-150f, 40f), new Vector2(0f, 40f), new Vector2(150f, 40f),
                new Vector2(-150f, -30f), new Vector2(0f, -30f), new Vector2(150f, -30f),
                new Vector2(0f, -120f),
            };
            for (int i = 0; i < 7; i++)
            {
                var value = MakeText(resultsRoot.transform, "ResultsValue" + i, "0", 20, new Color(0.43f, 0.89f, 1f), TextAnchor.MiddleCenter, positions[i], new Vector2(110f, 30f));
                var label = MakeText(resultsRoot.transform, "ResultsLabel" + i, cellLabels[i].ToUpperInvariant(), 9, new Color(0.6f, 0.65f, 0.75f), TextAnchor.MiddleCenter, new Vector2(positions[i].x, positions[i].y - 24f), new Vector2(120f, 20f));
                resultCells.Add((value, label));
            }

            againBtn = MakeButton(resultsRoot.transform, "Again", "SCAN AGAIN", new Vector2(0f, -190f));
            againBtn.onClick.AddListener(() => OnRestart?.Invoke());

            Select(topBar, false);
            Select(listRoot, false);
            Select(reticleRoot, false);
            Select(controlsRoot, false);
            Select(resultsRoot, false);
            Select(startRoot, true);
        }

        private GameObject MakeOverlay(Transform parent, string name)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one;
            rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
            var img = go.GetComponent<Image>();
            img.color = new Color(0.04f, 0.05f, 0.12f, 0.88f);
            img.raycastTarget = true;
            return go;
        }

        private Text MakeText(Transform parent, string name, string text, int size, Color color, TextAnchor anchor, Vector2 anchoredPos, Vector2 size)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(0.5f, 0.5f);
            rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = size;
            rt.anchoredPosition = anchoredPos;
            var t = go.GetComponent<Text>();
            t.text = text;
            t.color = color;
            t.fontSize = size;
            t.alignment = anchor;
            t.enableWordWrapping = false;
            return t;
        }

        private Button MakeButton(Transform parent, string name, string label, Vector2 anchoredPos, Color? bg = null)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(Button));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(0.5f, 0.5f); rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = new Vector2(240f, 52f);
            rt.anchoredPosition = anchoredPos;
            var img = go.GetComponent<Image>();
            img.color = bg ?? new Color(0.43f, 0.89f, 1f, 0.22f);
            img.raycastTarget = true;
            MakeText(go.transform, "Label", label, 17, Color.white, TextAnchor.MiddleCenter, Vector2.zero, new Vector2(230f, 40f));
            return go.GetComponent<Button>();
        }

        private void Select(GameObject go, bool visible)
        {
            if (go != null) go.SetActive(visible);
        }

        // ---------------------------------------------------------------- effects

        public void ShowStart()
        {
            Select(startRoot, true); Select(resultsRoot, false);
            Select(topBar, false); Select(listRoot, false); Select(reticleRoot, false); Select(controlsRoot, false);
        }

        public void ShowHUD()
        {
            Select(startRoot, false); Select(resultsRoot, false);
            Select(topBar, true); Select(listRoot, true); Select(reticleRoot, true); Select(controlsRoot, true);
        }

        public void ShowResults(int durationSec, int discovered, int captured, int score, int best, float? meanAcc, float meanConf)
        {
            Select(startRoot, false); Select(topBar, false); Select(listRoot, false);
            Select(reticleRoot, false); Select(controlsRoot, false);
            Select(resultsRoot, true);

            var texts = new[]
            {
                FormatTime(durationSec),
                discovered.ToString(),
                captured.ToString(),
                score.ToString(),
                meanAcc.HasValue ? meanAcc.Value.ToString("0.00") + " m" : "—",
                Mathf.RoundToInt(meanConf * 100f) + "%",
                best.ToString(),
            };
            for (int i = 0; i < resultCells.Count && i < texts.Length; i++)
                resultCells[i].value.text = texts[i];
        }

        public void SetStatus(string text) { if (statusText != null) statusText.text = text; }
        public void SetHeading(float heading)
        {
            if (headingText != null) headingText.text = $"{Coordinate.Cardinal(heading)} · {Mathf.RoundToInt(heading)}°";
        }
        public void SetTimer(int sec) { if (timerText != null) timerText.text = FormatTime(sec); }
        public void SetScore(int score, int captured)
        {
            if (scoreText != null) scoreText.text = score.ToString();
            if (capturedText != null) capturedText.text = captured.ToString();
        }
        public void SetReticleLabel(string text) { if (reticleText != null) reticleText.text = text; }

        public void SetFatalNote(string msg)
        {
            if (fatalPanel == null || fatalText == null) return;
            fatalText.text = msg;
            fatalPanel.SetActive(!string.IsNullOrEmpty(msg));
        }

        public void SetDeviceRows(List<DeviceRowData> rowsIn)
        {
            int count = rowsIn?.Count ?? 0;
            if (listEmpty != null) listEmpty.gameObject.SetActive(count == 0);
            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                if (i >= count)
                {
                    r.gameObject.SetActive(false);
                    continue;
                }
                r.gameObject.SetActive(true);
                var d = rowsIn[i];
                r.text = $"{d.Name} · {FormatDistance(d.Distance)} · {(d.RelativeBearing != 0f ? d.RelativeBearing.ToString("+0;-0") + "°" : "—")}";
            }
        }

        // ---------------------------------------------------------------- helpers

        private static string FormatTime(int sec) => $"{sec / 60:00}:{sec % 60:00}";
        private static string FormatDistance(float? d)
        {
            if (!d.HasValue || !float.IsFinite(d.Value)) return "—";
            if (d.Value < 1f) return $"{Mathf.RoundToInt(d.Value * 100f)} cm";
            if (d.Value < 10f) return $"{d.Value:0.0} m";
            return $"{Mathf.RoundToInt(d.Value)} m";
        }

    }
}
