from app.config import settings
from app.schemas import (
    DecisionType,
    FaceMatchResult,
    LivenessResult,
    QualityMetrics,
    VerificationAnalysisResponse,
)


class VerificationDecisionService:
    """Combines face count, quality, liveness, and face match into calibrated verification decisions."""

    def decide(
        self,
        face_count_max: int,
        frames_with_single_face: int,
        quality: QualityMetrics,
        liveness: LivenessResult,
        face_match: FaceMatchResult,
    ) -> VerificationAnalysisResponse:
        decision: DecisionType
        reason: str

        # 1 & 2: Face presence and single-face enforcement
        if frames_with_single_face == 0 and face_count_max == 0:
            decision = "NOT_VERIFIED"
            reason = "No face was detected in the submitted selfie video. Please face the camera in good lighting."
        elif face_count_max > 1:
            decision = "NOT_VERIFIED"
            reason = "Multiple faces were detected. Please ensure only you are visible in the frame."
        # 3: Quality check
        elif quality.status == "FAIL":
            decision = "NOT_VERIFIED"
            reason = f"Video quality was insufficient ({', '.join(quality.issues) or 'low clarity'}). Please try again in brighter, steady lighting."
        # 4: Liveness / Anti-spoofing check
        elif liveness.status == "FAIL":
            decision = "NOT_VERIFIED"
            reason = liveness.reason
        # 5: Face matching check
        elif face_match.status == "FAIL":
            decision = "NOT_VERIFIED"
            reason = face_match.reason
        # 6 & 7: High confidence vs. Uncertain (Manual Review)
        elif liveness.status == "PASS" and face_match.status == "PASS":
            decision = "VERIFIED"
            reason = "Liveness and facial identity match confirmed with high confidence."
        else:
            decision = "MANUAL_REVIEW"
            reasons = []
            if liveness.status == "UNCERTAIN":
                reasons.append(liveness.reason)
            if face_match.status == "UNCERTAIN":
                reasons.append(face_match.reason)
            reason = " ".join(reasons) or "Verification requires manual moderator review."

        return VerificationAnalysisResponse(
            decision=decision,
            liveness_status=liveness.status,
            liveness_score=liveness.score,
            face_match_status=face_match.status,
            face_match_score=face_match.best_similarity,
            quality_status=quality.status,
            quality_details=quality.model_dump(),
            anti_spoof_details={
                **liveness.anti_spoof.model_dump(),
                "challenges_passed": liveness.challenges_passed,
                "challenges_failed": liveness.challenges_failed,
            },
            review_reason=reason,
            model_version=settings.model_version,
            face_count_detected=face_count_max,
        )
