from typing import List, Optional, Tuple
import numpy as np

from app.config import settings
from app.schemas import FaceMatchResult
from app.services.face_detection import FaceDetectionService
from app.services.face_embedding import FaceEmbeddingService


class FaceMatchingService:
    """Compares live selfie embeddings against multiple authorized profile photos."""

    def __init__(
        self,
        detection_service: Optional[FaceDetectionService] = None,
        embedding_service: Optional[FaceEmbeddingService] = None,
    ):
        self.detection = detection_service or FaceDetectionService()
        self.embedding = embedding_service or FaceEmbeddingService()

    def match_against_profile_photos(
        self,
        selfie_embeddings: List[np.ndarray],
        profile_images_bgr: List[np.ndarray],
    ) -> FaceMatchResult:
        if not selfie_embeddings:
            return FaceMatchResult(
                status="FAIL",
                best_similarity=0.0,
                median_similarity=0.0,
                matched_photos_count=0,
                usable_profile_photos_count=0,
                rejected_profile_photos_count=len(profile_images_bgr),
                per_photo_scores=[],
                reason="No usable facial embedding could be extracted from the selfie video.",
            )

        profile_embeddings: List[np.ndarray] = []
        rejected_count = 0

        for img in profile_images_bgr:
            boxes, raw = self.detection.detect_faces(img)
            if len(boxes) != 1:
                # Reject profile photos with 0 or multiple faces
                rejected_count += 1
                continue
            raw_row = raw[0] if raw is not None and len(raw) > 0 else None
            emb = self.embedding.extract_embedding(img, boxes[0], raw_row)
            if emb is None:
                rejected_count += 1
                continue
            profile_embeddings.append(emb)

        if not profile_embeddings:
            return FaceMatchResult(
                status="UNCERTAIN",
                best_similarity=0.0,
                median_similarity=0.0,
                matched_photos_count=0,
                usable_profile_photos_count=0,
                rejected_profile_photos_count=rejected_count,
                per_photo_scores=[],
                reason="No profile photo contained a single clear detectable face for automated comparison.",
            )

        per_photo_scores: List[float] = []
        for prof_emb in profile_embeddings:
            sims = [self.embedding.cosine_similarity(s_emb, prof_emb) for s_emb in selfie_embeddings]
            per_photo_scores.append(round(max(sims), 4))

        best_sim = float(max(per_photo_scores))
        median_sim = float(np.median(per_photo_scores))
        matched_count = sum(1 for s in per_photo_scores if s >= settings.face_match_high_threshold)

        if best_sim >= settings.face_match_high_threshold and (
            len(per_photo_scores) == 1 or median_sim >= settings.face_match_low_threshold
        ):
            status = "PASS"
            reason = "Selfie facial features match the user's profile photographs."
        elif best_sim >= settings.face_match_low_threshold:
            status = "UNCERTAIN"
            reason = "Facial similarity is in the uncertain range; manual review recommended."
        else:
            status = "FAIL"
            reason = "Selfie does not match the user's profile photographs."

        return FaceMatchResult(
            status=status,
            best_similarity=round(best_sim, 4),
            median_similarity=round(median_sim, 4),
            matched_photos_count=matched_count,
            usable_profile_photos_count=len(profile_embeddings),
            rejected_profile_photos_count=rejected_count,
            per_photo_scores=per_photo_scores,
            reason=reason,
        )
