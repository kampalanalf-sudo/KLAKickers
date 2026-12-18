///////////////////////////////////////////////////////////////////////////////
// KLAKickers — procedural world builder (Unity).
//
// Mirrors the web app's 3D world: a dusk backdrop, a heightfield terrain with
// a flattened playground, scattered rocks and stylized pines, a sun glow and
// the 2.5 m capture ring. All created at runtime from code — no imported
// assets required.
//
// NOT VERIFIED: authored without a Unity editor in the sandbox — verify before
// shipping. Design follows src/world/scene.ts; see README §"3D world".
///////////////////////////////////////////////////////////////////////////////

using System;
using UnityEngine;

namespace KLAKickers.World
{
    public static class WorldBuilder
    {
        static readonly System.Random rng = new System.Random(42);

        static readonly Color duskTerrain = new Color(0.23f, 0.16f, 0.20f);
        static readonly Color foliage = new Color(0.11f, 0.17f, 0.16f);
        static readonly Color trunkColor = new Color(0.19f, 0.15f, 0.12f);
        static readonly Color rockA = new Color(0.22f, 0.17f, 0.21f);
        static readonly Color rockB = new Color(0.29f, 0.21f, 0.26f);
        static readonly Color sunGlow = new Color(1.0f, 0.81f, 0.60f);
        static readonly Color captureRing = new Color(0.31f, 0.89f, 1.0f, 0.35f);

        // Same heightfield as the web app (src/world/scene.ts).
        public static float TerrainHeight(float x, float z)
        {
            float dist = Mathf.Sqrt(x * x + z * z);
            float y = 0.6f * Mathf.Sin(x * 0.045f + z * 0.031f)
                    + 0.45f * Mathf.Sin(x * 0.11f - z * 0.075f + 2.1f)
                    + 0.35f * Mathf.Cos(x * 0.021f - z * 0.043f + 1.2f);
            float flatten = Mathf.SmoothStep(6f, 26f, dist);
            y *= flatten;
            if (dist > 60f) y += Mathf.Pow((dist - 60f) / 70f, 2.2f) * 38f;
            return y;
        }

        /// <summary>Dusk backdrop dome (BackSide, unlit, fog off).</summary>
        public static Mesh BuildSky()
        {
            float radius = 700f;
            var mesh = new Mesh();
            mesh.name = "SkyDome";
            mesh.vertices = SphereVertices(radius);
            mesh.uv = new Vector2[mesh.vertices.Length];
            mesh.triangles = SphereTriangles(mesh.vertices.Length);
            mesh.RecalculateNormals();
            return mesh;
        }

        static Vector3[] SphereVertices(float radius)
        {
            // A modest subdivision sphere (32x16) — cheap, no texture needed.
            var list = new System.Collections.Generic.List<Vector3>();
            int stacks = 18, slices = 32;
            for (int a = 0; a <= stacks; a++)
            {
                float v = a / (float)stacks;
                float theta = v * Mathf.PI;
                float z = Mathf.Cos(theta) * radius;
                float r = Mathf.Sin(theta) * radius;
                for (int b = 0; b <= slices; b++)
                {
                    float u = b / (float)slices;
                    float alpha = u * 2f * Mathf.PI;
                    list.Add(new Vector3(Mathf.Cos(alpha) * r, z, Mathf.Sin(alpha) * r));
                }
            }
            return list.ToArray();
        }

        static int[] SphereTriangles(int totalVerts)
        {
            var tris = new System.Collections.Generic.List<int>();
            int slices = 32;
            for (int a = 0; a < 17; a++)
            {
                for (int b = 0; b < slices; b++)
                {
                    int i00 = a * (slices + 1) + b;
                    int i10 = (a + 1) * (slices + 1) + b;
                    int i01 = a * (slices + 1) + b + 1;
                    int i11 = (a + 1) * (slices + 1) + b + 1;
                    tris.Add(i00); tris.Add(i10); tris.Add(i01);
                    tris.Add(i01); tris.Add(i10); tris.Add(i11);
                }
            }
            return tris.ToArray();
        }

        /// <summary>Heightfield terrain mesh.</summary>
        public static Mesh BuildTerrain(float size = 260f, int segments = 128)
        {
            float step = size / (float)(segments - 1);
            var vertices = new Vector3[segments * segments];
            int i = 0;
            for (int az = 0; az < segments; az++)
            {
                for (int ax = 0; ax < segments; ax++)
                {
                    float x = ax * step - size * 0.5f;
                    float z = az * step - size * 0.5f;
                    vertices[i++] = new Vector3(x, TerrainHeight(x, z), z);
                }
            }

            var triangles = new System.Collections.Generic.List<int>();
            for (int az = 0; az < segments - 1; az++)
            {
                for (int ax = 0; ax < segments - 1; ax++)
                {
                    int i00 = az * segments + ax;
                    int i10 = (az + 1) * segments + ax;
                    int i01 = az * segments + ax + 1;
                    int i11 = (az + 1) * segments + ax + 1;
                    triangles.Add(i00); triangles.Add(i10); triangles.Add(i01);
                    triangles.Add(i01); triangles.Add(i10); triangles.Add(i11);
                }
            }

            var mesh = new Mesh();
            mesh.name = "Terrain";
            mesh.vertices = vertices;
            mesh.triangles = triangles.ToArray();
            mesh.RecalculateNormals();
            return mesh;
        }

        /// <summary>Flat ring mesh (capture ring / beacon rings).</summary>
        public static Mesh BuildFlatRing(float innerRadius, float outerRadius, int segments = 64, float y = 0.07f)
        {
            var vertices = new Vector3[segments * 2];
            var triangles = new int[segments * 6];
            for (int i = 0; i < segments; i++)
            {
                float t = i / (float)segments * Mathf.PI * 2f;
                vertices[i * 2] = new Vector3(Mathf.Cos(t) * innerRadius, y, Mathf.Sin(t) * innerRadius);
                vertices[i * 2 + 1] = new Vector3(Mathf.Cos(t) * outerRadius, y, Mathf.Sin(t) * outerRadius);
            }
            for (int i = 0; i < segments; i++)
            {
                int next = (i + 1) % segments;
                int i00 = i * 2, i01 = i * 2 + 1, i10 = next * 2, i11 = next * 2 + 1;
                triangles[i * 6] = i00;
                triangles[i * 6 + 1] = i10;
                triangles[i * 6 + 2] = i01;
                triangles[i * 6 + 3] = i01;
                triangles[i * 6 + 4] = i10;
                triangles[i * 6 + 5] = i11;
            }
            var mesh = new Mesh();
            mesh.name = "FlatRing";
            mesh.vertices = vertices;
            mesh.triangles = triangles;
            mesh.RecalculateNormals();
            return mesh;
        }

        /// <summary>A stylized pine (cone stack + cylinder trunk).</summary>
        public static GameObject BuildPine(float scale, Transform parent)
        {
            var root = new GameObject("Pine");
            root.transform.SetParent(parent, false);

            var trunk = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            trunk.name = "Trunk";
            trunk.transform.SetParent(root.transform, false);
            trunk.transform.localPosition = new Vector3(0f, 0.85f * scale, 0f);
            trunk.transform.localScale = new Vector3(0.14f * scale, 0.85f * scale, 0.14f * scale);
            AddMaterial(trunk, trunkColor);

            var cone1 = GameObject.CreatePrimitive(PrimitiveType.Cone);
            cone1.name = "FoliageA";
            cone1.transform.SetParent(root.transform, false);
            cone1.transform.localPosition = new Vector3(0f, (1.7f + 1.15f) * scale, 0f);
            cone1.transform.localScale = new Vector3(0.65f * scale, 1.35f * scale, 0.65f * scale);
            AddMaterial(cone1, foliage);

            var cone2 = GameObject.CreatePrimitive(PrimitiveType.Cone);
            cone2.name = "FoliageB";
            cone2.transform.SetParent(root.transform, false);
            cone2.transform.localPosition = new Vector3(0f, (1.7f + 2.35f) * scale, 0f);
            cone2.transform.localScale = new Vector3(0.45f * scale, 1.05f * scale, 0.45f * scale);
            AddMaterial(cone2, foliage);

            return root;
        }

        /// <summary>A stylized rock (flattened sphere with random orientation).</summary>
        public static GameObject BuildRock(float scale, Transform parent)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            go.name = "Rock";
            go.transform.SetParent(parent, false);
            go.transform.localPosition = new Vector3(0f, scale * 0.28f, 0f);
            go.transform.localScale = new Vector3(
                scale * (0.75f + (float)rng.NextDouble() * 0.5f),
                scale * (0.5f + (float)rng.NextDouble() * 0.35f),
                scale * (0.75f + (float)rng.NextDouble() * 0.5f));
            go.transform.localRotation = Quaternion.Euler(
                (float)rng.NextDouble() * 180f, (float)rng.NextDouble() * 180f, (float)rng.NextDouble() * 180f);
            AddMaterial(go, (rng.NextDouble() < 0.5) ? rockA : rockB);
            return go;
        }

        static void AddMaterial(GameObject go, Color color)
        {
            var mat = new Material(Shader.Find("Standard"));
            mat.color = color;
            mat.smoothness = 0.2f;
            var renderer = go.GetComponent<MeshRenderer>();
            if (renderer != null) renderer.material = mat;
        }

        /// <summary>Assemble the full world under a new child of the given parent.</summary>
        public static GameObject Build(Transform parent)
        {
            var root = new GameObject("WorldRoot");
            root.transform.SetParent(parent, false);

            // Sky dome
            var skyMesh = BuildSky();
            var skyGo = new GameObject("Sky");
            skyGo.transform.SetParent(root.transform, false);
            var skyFilter = skyGo.AddComponent<MeshFilter>();
            skyFilter.mesh = skyMesh;
            var skyMat = new Material(Shader.Find("Unlit/Color"));
            skyMat.color = new Color(0.10f, 0.09f, 0.15f);
            skyMat.SetInt("_Cull", 0); // BackSide-ish: no cull
            var skyRenderer = skyGo.AddComponent<MeshRenderer>();
            skyRenderer.material = skyMat;
            skyRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            // Sun glow
            var sun = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            sun.name = "SunGlow";
            sun.transform.SetParent(root.transform, false);
            sun.transform.localPosition = new Vector3(-420f, 95f, -520f);
            sun.transform.localScale = new Vector3(120f, 120f, 120f);
            var sunMat = new Material(Shader.Find("Unlit/Color"));
            sunMat.color = sunGlow;
            var sunRenderer = sun.GetComponent<MeshRenderer>();
            if (sunRenderer != null) sunRenderer.material = sunMat;

            // Terrain
            var terrainMesh = BuildTerrain(260f, 128);
            var terrainGo = new GameObject("Terrain");
            terrainGo.transform.SetParent(root.transform, false);
            var terrainFilter = terrainGo.AddComponent<MeshFilter>();
            terrainFilter.mesh = terrainMesh;
            var terrainMat = new Material(Shader.Find("Standard"));
            terrainMat.color = duskTerrain;
            terrainMat.smoothness = 0.05f;
            var terrainRenderer = terrainGo.AddComponent<MeshRenderer>();
            terrainRenderer.material = terrainMat;
            terrainGo.AddComponent<MeshCollider>().sharedMesh = terrainMesh;

            // Scatter props (playground stays clear)
            for (int i = 0; i < 46; i++)
            {
                float r = 22f + (float)rng.NextDouble() * 95f;
                float a = (float)rng.NextDouble() * 2f * Mathf.PI;
                float x = Mathf.Cos(a) * r;
                float z = Mathf.Sin(a) * r;
                float s = 0.5f + Mathf.Pow((float)rng.NextDouble(), 2.1f) * 4.6f;
                var rock = BuildRock(s, root.transform);
                rock.transform.position = new Vector3(x, TerrainHeight(x, z), z);
            }

            for (int i = 0; i < 24; i++)
            {
                float r = 14f + (float)rng.NextDouble() * 85f;
                float a = (float)rng.NextDouble() * 2f * Mathf.PI;
                float x = Mathf.Cos(a) * r;
                float z = Mathf.Sin(a) * r;
                float s = 0.8f + (float)rng.NextDouble() * 1.9f;
                var tree = BuildPine(s, root.transform);
                tree.transform.position = new Vector3(x, TerrainHeight(x, z), z);
                tree.transform.rotation = Quaternion.Euler(0f, (float)rng.NextDouble() * 360f, 0f);
            }

            // Capture ring (2.5 m, translucent)
            var ringMesh = BuildFlatRing(2.22f, 2.5f, 72, 0.07f);
            var ringGo = new GameObject("CaptureRing");
            ringGo.transform.SetParent(root.transform, false);
            var ringFilter = ringGo.AddComponent<MeshFilter>();
            ringFilter.mesh = ringMesh;
            var ringMat = new Material(Shader.Find("Unlit/Color"));
            ringMat.color = new Color(0.31f, 0.89f, 1.0f, 0.75f);
            ringMat.SetInt("_Cull", 0);
            var ringRenderer = ringGo.AddComponent<MeshRenderer>();
            ringRenderer.material = ringMat;
            ringRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            return root;
        }

        public static void Dispose(GameObject worldRoot)
        {
            if (worldRoot == null) return;
#if UNITY_EDITOR || UNITY_STANDALONE || UNITY_ANDROID || UNITY_IOS || UNITY_WEBGL
            UnityEngine.Object.Destroy(worldRoot);
#endif
        }
    }
}
