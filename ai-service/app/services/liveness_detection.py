from typing import List, Optional, Tuple
import numpy as np

from app.config import settings
from app.schemas import ChallengeSpec, FaceBox, LivenessResult
from app.services.anti_spoofing import AntiSpoofingService


class LivenessDetectionService:
    """Evaluates randomized challenge completion + anti-spoofing presentation attack detection."""

    def __init__(self, anti_spoof_service: Optional[AntiSpoofingService] = None):
        self.anti_spoof = anti_spoof_service or AntiSpoofingService()

    def _evaluate_challenges(
        self,
        challenges: List[ChallengeSpec],
        poses: List[Optional[Tuple[float, float, float, float]]],
    ) -> Tuple[List[str], List[str]]:
        valid_poses = [p for p in poses if p is not None]
        if not valid_poses or not challenges:
            return [], [c.type for c in challenges]

        yaws = [p[0] for p in valid_poses]
        pitches = [p[1] for p in valid_poses]
        smiles = [p[2] for p in valid_poses]

        passed: List[str] = []
        failed: List[str] = []

        for ch in challenges:
            if ch.type == "LOOK_STRAIGHT":
                if any(abs(y) < 0.14 and abs(pt) < 0.16 for y, pt in zip(yaws, pitches)):
                    passed.append(ch.type)
                else:
                    failed.append(ch.type)
            elif ch.type == "TURN_LEFT":
                # Account for mirrored/unmirrored front camera by checking significant yaw shift
                if min(yaws) < -0.09 or max(yaws) > 0.09:
                    passed.append(ch.type)
                else:
                    failed.append(ch.type)
            elif ch.type == "TURN_RIGHT":
                if max(yaws) > 0.09 or min(yaws) < -0.09:
                    passed.append(ch.type)
                else:
                    failed.append(ch.type)
            elif ch.type == "NOD":
                if (max(pitches) - min(pitches)) > 0.06:
                    passed.append(ch.type)
                else:
                    failed.append(ch.type)
            elif ch.type == "SMILE":
                if max(smiles) > 0.36:
                    passed.append(ch.type)
                else:
                    failed.append(ch.type)

        return passed, failed

    def evaluate(
        self,
        frames_bgr: List[np.ndarray],
        face_boxes: List[Optional[FaceBox]],
        challenges: List[ChallengeSpec],
    ) -> LivenessResult:
        anti_spoof_metrics, poses = self.anti_spoof.evaluate(frames_bgr, face_boxes)
        passed, failed = self._evaluate_challenges(challenges, poses)

        challenge_ratio = (
            len(passed) / float(len(challenges))
            if challenges
            else 0.5
        )
        anti_spoof_confidence = 1.0 - anti_spoof_metrics.spoof_risk_score

        # Weighted liveness score combining PAD (65%) and challenge completion (35%)
        score = round(
            max(0.0, min(1.0, 0.65 * anti_spoof_confidence + 0.35 * challenge_ratio)),
            4,
        )

        if (
            anti_spoof_metrics.spoof_risk_score >= 0.55
            or score < settings.liveness_low_threshold
        ):
            status = "FAIL"
            reason = (
                "Liveness check failed: " + ", ".join(anti_spoof_metrics.flags)
                if anti_spoof_metrics.flags
                else "Liveness challenges were not completed clearly."
            )
        elif score >= settings.liveness_high_threshold and len(failed) == 0:
            status = "PASS"
            reason = "Live person confirmed with natural 3D geometry and challenge completion."
        else:
            status = "UNCERTAIN"
            reason = "Liveness signals were inconclusive; manual review recommended."

        return LivenessResult(
            status=status,
            score=score,
            challenges_passed=passed,
            challenges_failed=failed,
            anti_spoof=anti_spoof_metrics,
            reason=reason,
        )
