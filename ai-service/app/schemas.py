from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


DecisionType = Literal["VERIFIED", "MANUAL_REVIEW", "NOT_VERIFIED"]
CheckStatus = Literal["PASS", "UNCERTAIN", "FAIL"]
QualityStatus = Literal["PASS", "FAIL"]


class ChallengeSpec(BaseModel):
    type: Literal["LOOK_STRAIGHT", "TURN_LEFT", "TURN_RIGHT", "SMILE", "NOD"]
    instruction: str


class FaceBox(BaseModel):
    x: int
    y: int
    w: int
    h: int
    confidence: float
    landmarks: Optional[List[List[float]]] = None


class QualityMetrics(BaseModel):
    status: QualityStatus
    blur_score: float
    brightness: float
    contrast: float
    face_ratio: float
    usable_frames: int
    total_frames_sampled: int
    issues: List[str] = Field(default_factory=list)


class AntiSpoofMetrics(BaseModel):
    spoof_risk_score: float
    moire_score: float
    depth_3d_variance: float
    specular_score: float
    motion_consistency_score: float
    flags: List[str] = Field(default_factory=list)


class LivenessResult(BaseModel):
    status: CheckStatus
    score: float
    challenges_passed: List[str] = Field(default_factory=list)
    challenges_failed: List[str] = Field(default_factory=list)
    anti_spoof: AntiSpoofMetrics
    reason: str


class FaceMatchResult(BaseModel):
    status: CheckStatus
    best_similarity: float
    median_similarity: float
    matched_photos_count: int
    usable_profile_photos_count: int
    rejected_profile_photos_count: int
    per_photo_scores: List[float] = Field(default_factory=list)
    reason: str


class VerificationAnalysisResponse(BaseModel):
    decision: DecisionType
    liveness_status: CheckStatus
    liveness_score: float
    face_match_status: CheckStatus
    face_match_score: float
    quality_status: QualityStatus
    quality_details: Dict[str, Any]
    anti_spoof_details: Dict[str, Any]
    review_reason: str
    model_version: str
    face_count_detected: int
