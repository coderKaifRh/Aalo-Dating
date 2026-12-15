import numpy as np
import cv2
from fastapi.testclient import TestClient

from app.main import app
from app.schemas import AntiSpoofMetrics, FaceBox, FaceMatchResult, LivenessResult, QualityMetrics
from app.services.anti_spoofing import AntiSpoofingService
from app.services.face_embedding import FaceEmbeddingService
from app.services.face_quality import FaceQualityService
from app.services.verification_decision import VerificationDecisionService

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "model_version" in body


def test_quality_rejects_dark_and_blurry_frame():
    svc = FaceQualityService()
    dark_img = np.zeros((480, 640, 3), dtype=np.uint8)
    box = FaceBox(x=160, y=100, w=200, h=200, confidence=0.95)
    usable, blur, bright, contrast, ratio, issues = svc.evaluate_frame(dark_img, box)
    assert usable is False
    assert "too_dark" in issues
    assert "blurry_face" in issues
    assert ratio > 0.05


def test_quality_passes_sharp_well_lit_frame():
    svc = FaceQualityService()
    # Create textured well-lit synthetic face ROI
    rng = np.random.default_rng(42)
    img = rng.integers(80, 180, size=(480, 640, 3), dtype=np.uint8)
    box = FaceBox(x=160, y=100, w=220, h=240, confidence=0.98)
    usable, blur, bright, contrast, ratio, issues = svc.evaluate_frame(img, box)
    assert usable is True
    assert issues == []
    assert blur > 30.0
    assert 35.0 <= bright <= 235.0


def test_cosine_similarity_bounds():
    a = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    b = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    c = np.array([-1.0, 0.0, 0.0], dtype=np.float32)
    assert abs(FaceEmbeddingService.cosine_similarity(a, b) - 1.0) < 1e-5
    assert abs(FaceEmbeddingService.cosine_similarity(a, c) - (-1.0)) < 1e-5


def test_anti_spoofing_detects_static_frozen_frames():
    svc = AntiSpoofingService()
    # Identical repeated frames simulate a static photo replay
    frame = np.full((240, 320, 3), 128, dtype=np.uint8)
    cv2.rectangle(frame, (80, 50), (220, 190), (200, 200, 200), -1)
    box = FaceBox(x=80, y=50, w=140, h=140, confidence=0.9)
    metrics, _ = svc.evaluate([frame, frame.copy(), frame.copy()], [box, box, box])
    assert "abnormal_motion_consistency" in metrics.flags
    assert metrics.motion_consistency_score < 0.4


def test_anti_spoofing_detects_high_frequency_moire_pattern():
    svc = AntiSpoofingService()
    # Synthetic periodic grid simulating LCD/OLED moire
    x = np.arange(128)
    y = np.arange(128)
    xx, yy = np.meshgrid(x, y)
    grid = (128 + 100 * np.sin(2 * np.pi * xx / 4.0) * np.sin(2 * np.pi * yy / 4.0)).astype(np.uint8)
    score = svc._compute_moire_score(grid)
    assert score > 0.35


def test_decision_engine_verified_manual_review_and_reject():
    decider = VerificationDecisionService()
    good_quality = QualityMetrics(
        status="PASS",
        blur_score=120.0,
        brightness=130.0,
        contrast=40.0,
        face_ratio=0.18,
        usable_frames=8,
        total_frames_sampled=8,
        issues=[],
    )
    anti_spoof = AntiSpoofMetrics(
        spoof_risk_score=0.05,
        moire_score=0.12,
        depth_3d_variance=0.045,
        specular_score=0.02,
        motion_consistency_score=0.92,
        flags=[],
    )
    live_pass = LivenessResult(
        status="PASS",
        score=0.91,
        challenges_passed=["LOOK_STRAIGHT", "TURN_LEFT"],
        challenges_failed=[],
        anti_spoof=anti_spoof,
        reason="Live",
    )
    match_pass = FaceMatchResult(
        status="PASS",
        best_similarity=0.61,
        median_similarity=0.55,
        matched_photos_count=2,
        usable_profile_photos_count=2,
        rejected_profile_photos_count=0,
        per_photo_scores=[0.61, 0.55],
        reason="Matched",
    )
    match_uncertain = FaceMatchResult(
        status="UNCERTAIN",
        best_similarity=0.34,
        median_similarity=0.34,
        matched_photos_count=0,
        usable_profile_photos_count=1,
        rejected_profile_photos_count=0,
        per_photo_scores=[0.34],
        reason="Uncertain",
    )

    # 1. Verified
    res_ok = decider.decide(1, 8, good_quality, live_pass, match_pass)
    assert res_ok.decision == "VERIFIED"

    # 2. Uncertain -> Manual Review (never auto-reject!)
    res_rev = decider.decide(1, 8, good_quality, live_pass, match_uncertain)
    assert res_rev.decision == "MANUAL_REVIEW"

    # 3. Multiple faces -> Not Verified
    res_multi = decider.decide(2, 6, good_quality, live_pass, match_pass)
    assert res_multi.decision == "NOT_VERIFIED"

    # 4. No face -> Not Verified
    res_none = decider.decide(0, 0, good_quality, live_pass, match_pass)
    assert res_none.decision == "NOT_VERIFIED"
