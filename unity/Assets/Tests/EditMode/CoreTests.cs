///////////////////////////////////////////////////////////////////////////////
// KLAKickers — EditMode tests (Unity Test Framework).
// Mirror of the web app's Node test suite (23 tests) with identical expectations.
// NOT VERIFIED — authored without Unity in the sandbox; run in the test runner.
///////////////////////////////////////////////////////////////////////////////

using System;
using NUnit.Framework;
using KLAKickers.Core;

namespace KLAKickers.Tests
{
    public class CoordinateTests
    {
        [Test]
        public void WrapDeg_normalizes()
        {
            Assert.AreEqual(0f, Coordinate.WrapDeg(0f));
            Assert.AreEqual(10f, Coordinate.WrapDeg(370f));
            Assert.AreEqual(350f, Coordinate.WrapDeg(-10f));
            Assert.AreEqual(0f, Coordinate.WrapDeg(720f));
        }

        [Test]
        public void BearingDeg_east_north()
        {
            Assert.AreEqual(90f, Coordinate.BearingDeg(1f, 0f));
            Assert.AreEqual(0f, Coordinate.BearingDeg(0f, 1f));
            Assert.AreEqual(180f, Coordinate.BearingDeg(0f, -1f));
            Assert.AreEqual(270f, Coordinate.BearingDeg(-1f, 0f));
        }

        [Test]
        public void BearingTo_world_positions()
        {
            // Device 3m East and 2m North of the phone
            float b = Coordinate.BearingTo(3f, -2f, 0f, 0f);
            Assert.AreEqual(56.31f, b, 0.1f);
            Assert.AreEqual(0f, Coordinate.BearingTo(0f, -5f, 0f, 0f));
            Assert.AreEqual(180f, Coordinate.BearingTo(0f, 5f, 0f, 0f));
        }

        [Test]
        public void RelativeBearing_wraps_to_minus_180_to_180()
        {
            Assert.AreEqual(15f, Coordinate.RelativeBearing(45f, 30f));
            Assert.AreEqual(20f, Coordinate.RelativeBearing(10f, 350f));
            Assert.AreEqual(160f, Coordinate.RelativeBearing(170f, 10f));
            Assert.AreEqual(15f, Coordinate.RelativeBearing(5f, 350f));
        }

        [Test]
        public void ForwardVector_matches_heading_convention()
        {
            var fwd0 = Coordinate.ForwardVector(0f);
            Assert.AreEqual(0f, fwd0.X, 1e-12f);
            Assert.AreEqual(-1f, fwd0.Z, 1e-12f);
            var fwd90 = Coordinate.ForwardVector(90f);
            Assert.AreEqual(1f, fwd90.X, 1e-12f);
            Assert.AreEqual(0f, fwd90.Z, 1e-12f);
            var fwd45 = Coordinate.ForwardVector(45f);
            Assert.AreEqual(0.7071067811865476f, fwd45.X, 1e-12f);
        }

        [Test]
        public void Cardinal_labels()
        {
            Assert.AreEqual("N", Coordinate.Cardinal(0f));
            Assert.AreEqual("NE", Coordinate.Cardinal(45f));
            Assert.AreEqual("E", Coordinate.Cardinal(90f));
            Assert.AreEqual("SE", Coordinate.Cardinal(135f));
            Assert.AreEqual("S", Coordinate.Cardinal(180f));
            Assert.AreEqual("NW", Coordinate.Cardinal(315f));
        }

        [Test]
        public void Distance2D_pythagoras()
        {
            Assert.AreEqual(5f, Coordinate.Distance2D(0f, 0f, 3f, 4f));
        }
    }

    public class SignalTests
    {
        [Test]
        public void DistanceFromRss_path_loss()
        {
            float d = PathLoss.DistanceFromRss(-60f, 0f, 3f) ?? 0f;
            Assert.AreEqual(100f, d, 0.001f);
            float d2 = PathLoss.DistanceFromRss(-66f, -6f, 3f) ?? 0f;
            Assert.AreEqual(100f, d2, 0.001f);
            float d3 = PathLoss.DistanceFromRss(-48f, -8f, 3f) ?? 0f;
            Assert.AreEqual(Math.Pow(10.0, 40.0 / 30.0), d3, 0.01f);
        }

        [Test]
        public void DistanceFromRss_clamps_and_handles_null()
        {
            Assert.IsNull(PathLoss.DistanceFromRss(null, 0f));
            Assert.AreEqual(200f, PathLoss.DistanceFromRss(-95f, 0f, 3f));
            Assert.AreEqual(0.25f, PathLoss.DistanceFromRss(20f, 0f, 3f));
        }

        [Test]
        public void DistanceSigmaFromRssStd_scales_with_noise()
        {
            float d = PathLoss.DistanceFromRss(-60f, 0f, 3f) ?? 0f;
            Assert.Greater(PathLoss.DistanceSigmaFromRssStd(d, 5f, 3f), 5f);
            Assert.AreEqual(0f, PathLoss.DistanceSigmaFromRssStd(d, 0f, 3f));
        }

        [Test]
        public void Median_handles_empty_odd_even()
        {
            Assert.IsNull(PathLoss.Median(new float[] { }));
            Assert.AreEqual(3f, PathLoss.Median(new float[] { 3f }));
            Assert.AreEqual(2f, PathLoss.Median(new float[] { 4f, 2f, 1f }));
            Assert.AreEqual(3f, PathLoss.Median(new float[] { 4f, 2f }));
            Assert.AreEqual(2.5f, PathLoss.Median(new float[] { 1f, 2f, 3f, 4f }));
        }

        [Test]
        public void StdDev_null_below_two_samples()
        {
            Assert.IsNull(PathLoss.StdDev(new float[] { }));
            Assert.IsNull(PathLoss.StdDev(new float[] { 1f }));
            Assert.AreEqual(Math.Sqrt(2f / 3f), PathLoss.StdDev(new float[] { 1f, 2f, 3f }) ?? 0f, 1e-9f);
        }

        [Test]
        public void RssEstimator_smooths_and_confidence()
        {
            var est = new RssEstimator(48);
            for (int i = 0; i < 20; i++)
                est.Add(-60f + System.Math.Sin(i * 1.7f) * 2.5f, 0f, 1000f + i * 10f);
            var out1 = est.Estimate();
            Assert.IsTrue(out1.Distance.HasValue && out1.Distance.Value > 10f && out1.Distance.Value < 200f);
            Assert.IsTrue(out1.Sigma > 0f && out1.Sigma < out1.Distance.Value);
            Assert.Greater(out1.Confidence, 0.3f);
            Assert.AreEqual(20, out1.Samples);
        }

        [Test]
        public void RssEstimator_empty_window_returns_null_distance_zero_confidence()
        {
            var est = new RssEstimator();
            var out1 = est.Estimate();
            Assert.IsNull(out1.Distance);
            Assert.AreEqual(0f, out1.Confidence);
            Assert.IsTrue(out1.TxAssumed);
        }

        [Test]
        public void RssEstimator_tx_power_default_when_not_reported()
        {
            var est = new RssEstimator();
            est.Add(-72f, null, 1000f);
            var out1 = est.Estimate();
            Assert.IsTrue(out1.TxAssumed);
            Assert.IsTrue(out1.Distance.HasValue);
            Assert.AreEqual(PathLoss.DistanceFromRss(-72f, PathLoss.TX_POWER_DEFAULT_DBM, 3f), out1.Distance, 0.001f);
        }

        [Test]
        public void RssEstimator_reported_tx_power_preferred()
        {
            var est = new RssEstimator();
            est.Add(-72f, -8f, 1000f);
            var out1 = est.Estimate();
            Assert.IsFalse(out1.TxAssumed);
            Assert.AreEqual(PathLoss.DistanceFromRss(-72f, -8f, 3f), out1.Distance, 0.001f);
        }
    }

    public class StepDetectorTests
    {
        [Test]
        public void Step_fires_on_impact_not_steady_plateau()
        {
            var d = new StepDetector(300f, 0.35f, 4f);
            int steps = 0;
            for (int i = 0; i < 40; i++)
            {
                if (d.Update(0.2f, 1.0f, 0.3f, i * 20f).Step) steps++;
            }
            Assert.AreEqual(0, steps);

            int spikes = 0;
            for (int i = 0; i < 8; i++)
            {
                if (d.Update(0.4f, 2.6f, 0.5f, 1000f + i * 700f).Step) spikes++;
            }
            Assert.GreaterOrEqual(spikes, 2);
        }

        [Test]
        public void Step_respects_min_interval()
        {
            var d = new StepDetector(350f, 0.35f, 4f);
            int steps = 0;
            for (int i = 0; i < 20; i++)
            {
                if (d.Update(0.4f, 2.6f, 0.5f, 1000f + i * 120f).Step) steps++;
            }
            Assert.LessOrEqual(steps, 3);
        }

        [Test]
        public void Reset_clears_state()
        {
            var d = new StepDetector(300f, 0.35f, 4f);
            d.Update(0.4f, 2.6f, 0.5f, 1000f);
            d.Reset();
            Assert.AreEqual(0, d.Steps);
        }
    }

    public class TrilaterationTests
    {
        [Test]
        public void Insufficient_samples_report_insufficient()
        {
            var t = new Trilateration();
            t.Add(0f, 0f, 5f, 0.5f, 1000f);
            t.Add(1f, 0f, 4.5f, 0.5f, 1200f);
            var out1 = t.Estimate(0f, 0f, 1300f);
            Assert.AreEqual(TrilaterationEstimate.Status.Insufficient, out1.Status);
            Assert.AreEqual(2, out1.N);
            Assert.IsTrue(float.IsNaN(out1.Distance));
        }

        [Test]
        public void Converges_on_synthetic_device()
        {
            var t = new Trilateration();
            float deviceX = 3.2f, deviceZ = -1.7f; // north = -Z
            float[] phoneX = { 0f, 0.8f, 2.1f, 3.4f, 4.6f };
            float now = 1000f;
            for (int i = 0; i < phoneX.Length; i++)
            {
                float d = Coordinate.Distance2D(phoneX[i], 0f, deviceX, deviceZ);
                float noisy = d + System.Math.Sin(i * 3.1f) * 0.12f;
                t.Add(phoneX[i], 0f, noisy, 0.35f, now + i * 1000f);
            }
            var out1 = t.Estimate(phoneX[phoneX.Length - 1], 0f, now + 5000f);
            Assert.AreEqual(TrilaterationEstimate.Status.Ok, out1.Status);
            Assert.GreaterOrEqual(out1.N, 4);
            float err = Coordinate.Distance2D(out1.X, out1.Z, deviceX, deviceZ);
            Assert.Less(err, 0.8f);
            Assert.Greater(out1.Confidence, 0.3f);
        }

        [Test]
        public void Stale_samples_dropped_by_time_window()
        {
            var t = new Trilateration();
            float deviceX = 2f, deviceZ = -2f;
            for (int i = 0; i < 5; i++)
            {
                float d = Coordinate.Distance2D(i * 0.9f, 0f, deviceX, deviceZ);
                t.Add(i * 0.9f, 0f, d, 0.3f, 1000f + i * 1000f);
            }
            Assert.GreaterOrEqual(t.Count, 3);
            var out1 = t.Estimate(0f, 0f, 70000f);
            Assert.AreEqual(0, t.Count);
            Assert.AreEqual(TrilaterationEstimate.Status.Insufficient, out1.Status);
        }

        [Test]
        public void Singular_geometry_does_not_crash()
        {
            var t = new Trilateration();
            for (int i = 0; i < 6; i++)
                t.Add(i * 0.5f, 0f, i * 0.5f, 0.2f, 1000f + i * 100f);
            var out1 = t.Estimate(2.5f, 0f, 2000f);
            Assert.True(out1.Status == TrilaterationEstimate.Status.Failed ||
                        out1.Status == TrilaterationEstimate.Status.Ok ||
                        out1.Status == TrilaterationEstimate.Status.Insufficient);
        }
    }
}
