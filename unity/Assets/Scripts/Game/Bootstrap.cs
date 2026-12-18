///////////////////////////////////////////////////////////////////////////////
// KLAKickers — one-tap scene bootstrap.
//
// The game carries everything (world, camera, HUD, BLE, motion) in code.
// Attach this to an empty GameObject named "KLAKickers" in the scene and the
// app self-starts. It is intentionally scene-light — no scene data required.
//
// NOT VERIFIED — see README §"How to run".
///////////////////////////////////////////////////////////////////////////////

using UnityEngine;
using KLAKickers.Game;

namespace KLAKickers.Bootstrap
{
    public sealed class Bootstrap : MonoBehaviour
    {
        private KLAKickersGame game;

        private void Awake()
        {
            if (GetComponent<KLAKickersGame>() == null) game = gameObject.AddComponent<KLAKickersGame>();
            DontDestroyOnLoad(gameObject);
        }

        private void Start()
        {
            // Intentional: the game owns all subsystems; Bootstrap only hosts it.
        }

        public KLAKickersGame Game => game ?? GetComponent<KLAKickersGame>();
    }
}
