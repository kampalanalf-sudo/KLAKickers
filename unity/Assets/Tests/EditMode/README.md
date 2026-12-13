# EditMode tests (Unity Test Framework)

Mirror of the web app's 23 Node tests, kept identical in expectations.
These run against the pure logic in `Assets/Scripts/Core/`.

**Not run here** — this scaffold was authored without Unity in the sandbox.
Run them in the Unity Test Runner (Window → General → Test Runner → EditMode).

## Coverage (23 tests)

- Coordinate: wrapDeg, bearingDeg, bearingTo, relativeBearing, forwardVector, cardinal, distance2D
- Signal: distanceFromRss path-loss, clamps + null, sigma scaling, median, stdDev, RssEstimator (smoothing, empties, tx-power default vs reported)
- Steps: impact vs plateau, min-interval, reset
- Trilateration: insufficient, convergence on synthetic device position, stale-sample time window, singular geometry (no crash)

## Files

- `CoreTests.cs` — the test suite.
- `KLAKickersTests.EditMode.asmdef` — wires the test assembly into the Test Runner.
