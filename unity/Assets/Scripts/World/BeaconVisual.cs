///////////////////////////////////////////////////////////////////////////////
// KLAKickers — 3D beacon visual (Unity).
// Hologram column + glow + ground ring + rotating torus, built at runtime
// from primitives. Additive blending is traded for reliability of a plain
// transparent material (see README §"3D world").
// NOT VERIFIED — see README.
///////////////////////////////////////////////////////////////////////////////

using UnityEngine;

namespace KLAKickers.World
{
    public sealed class BeaconVisual
    {
        public readonly GameObject Group;
        public readonly GameObject Column;
        public readonly GameObject Glow;
        public readonly GameObject Ring;
        public readonly GameObject Torus;

        private readonly Material columnMat;
        private readonly Material ringMat;
        private readonly Material torusMat;
        private readonly Material glowMat;

        public bool Captured;

        public BeaconVisual(Transform parent, Color color)
        {
            // Dedicated container for the whole beacon
            Group = new GameObject("Beacon");
            Group.transform.SetParent(parent, false);

            // Column
            Column = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            Column.name = "Column";
            Column.transform.SetParent(Group.transform, false);
            Column.transform.localPosition = new Vector3(0f, 2.6f, 0f);
            Column.transform.localScale = new Vector3(0.42f, 2.6f, 0.42f);
            columnMat = new Material(Shader.Find("Standard"));
            columnMat.color = color;
            columnMat.SetFloat("_Smoothness", 0.4f);
            columnMat.SetInt("_Cull", 0);
            var colRend = Column.GetComponent<MeshRenderer>();
            if (colRend != null) colRend.material = columnMat;

            // Glow (unlit sphere)
            Glow = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            Glow.name = "Glow";
            Glow.transform.SetParent(Group.transform, false);
            Glow.transform.localPosition = new Vector3(0f, 4.4f, 0f);
            Glow.transform.localScale = new Vector3(1.5f, 1.5f, 1.5f);
            glowMat = new Material(Shader.Find("Unlit/Color"));
            glowMat.color = new Color(1f, 0.94f, 0.84f, 0.9f);
            var glowRend = Glow.GetComponent<MeshRenderer>();
            if (glowRend != null) glowRend.material = glowMat;

            // Ground ring
            var ringMesh = WorldBuilder.BuildFlatRing(0.85f, 1.0f, 48, 0.06f);
            Ring = new GameObject("Ring");
            Ring.transform.SetParent(Group.transform, false);
            Ring.AddComponent<MeshFilter>().mesh = ringMesh;
            ringMat = new Material(Shader.Find("Unlit/Color"));
            ringMat.color = new Color(color.r, color.g, color.b, 0.85f);
            ringMat.SetInt("_Cull", 0);
            Ring.AddComponent<MeshRenderer>().material = ringMat;

            // Rotating torus
            Torus = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            Torus.name = "Torus";
            Torus.transform.SetParent(Group.transform, false);
            Torus.transform.localPosition = new Vector3(0f, 3.6f, 0f);
            Torus.transform.localScale = new Vector3(1.9f, 0.045f, 1.9f);
            torusMat = new Material(Shader.Find("Standard"));
            torusMat.color = color;
            torusMat.SetFloat("_Smoothness", 0.4f);
            var torusRend = Torus.GetComponent<MeshRenderer>();
            if (torusRend != null) torusRend.material = torusMat;

        }

        /// <summary>Move the whole beacon to a world position and scale-in it.</summary>
        public void Place(Vector3 worldPosition) => Group.transform.position = worldPosition;

        public void SetVisibility(bool v)
        {
            Column.SetActive(v); Glow.SetActive(v); Ring.SetActive(v); Torus.SetActive(v);
        }

        public void SetCaptured(bool captured)
        {
            Captured = captured;
            var color = captured ? new Color(1f, 0.77f, 0.42f) : new Color(0.43f, 0.89f, 1f);
            columnMat.color = color;
            ringMat.color = new Color(color.r, color.g, color.b, captured ? 0.5f : 0.85f);
            torusMat.color = color;
        }

        public void Update(float t)
        {
            if (!Group.activeSelf) return;
            var s = 1.3f + 0.3f * Mathf.Sin(t * 2.6f);
            Glow.transform.localScale = new Vector3(s, s, s);
            Torus.transform.Rotate(0f, 90f * Time.deltaTime * 1.4f, 0f);
            Torus.transform.localPosition = new Vector3(0f, 3.6f + Mathf.Sin(t * 1.15f) * 0.28f, 0f);
        }

        public void Dispose()
        {
            // Parent and its children are destroyed by the caller's WorldBuilder.Dispose.
            // Here we only release nothing (no external handles held).
        }
    }

    /// <summary>A dashed-ish ground ring for devices without a located bearing.</summary>
    public sealed class UnknownRing
    {
        public readonly GameObject Go;
        private readonly Material ringMat;
        private readonly float baseScale;

        public UnknownRing(Transform parent)
        {
            var mesh = WorldBuilder.BuildFlatRing(0.96f, 1.0f, 64, 0.05f);
            Go = new GameObject("UnknownRing");
            Go.transform.SetParent(parent, false);
            Go.AddComponent<MeshFilter>().mesh = mesh;
            ringMat = new Material(Shader.Find("Unlit/Color"));
            ringMat.color = new Color(0.43f, 0.89f, 1f, 0.5f);
            ringMat.SetInt("_Cull", 0);
            Go.AddComponent<MeshRenderer>().material = ringMat;
            baseScale = 1f;
        }

        public void Place(float x, float z) => Go.transform.position = new Vector3(x, 0f, z);

        public void SetRadius(float r)
        {
            float rr = Mathf.Max(r, 0.6f);
            Go.transform.localScale = new Vector3(rr, 1f, rr);
        }

        public void Pulse(float t)
        {
            ringMat.color = new Color(0.43f, 0.89f, 1f, 0.3f + 0.25f * (0.5f + 0.5f * Mathf.Sin(t * 3.2f)));
        }

        public void SetVisibility(bool v) => Go.SetActive(v);

        public void Dispose() { }
    }
}
