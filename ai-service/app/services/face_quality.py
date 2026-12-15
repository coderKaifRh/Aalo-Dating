from typing import List, Tuple
import cv2
import numpy as np

from app.config import settings
from app.schemas import FaceBox, QualityMetrics


class FaceQualityService:
    """Validates frame sharpness, brightness, contrast, and face framing."""

    def evaluate_frame(self, image_bgr: np.ndarray, face: FaceBox) -> Tuple[bool, float, float, float, float, List[str]]:
        h, w = image_bgr.shape[:2]
        frame_area = max(1, h * w)
        face_area = max(0, face.w * face.h)
        face_ratio = float(face_area) / float(frame_area)

        x1 = max(0, face.x)
        y1 = max(0, face.y)
        x2 = min(w, face.x + face.w)
        y2 = min(h, face.y + face.h)
        roi = image_bgr[y1:y2, x1:x2]
        if roi.size == 0:
            return False, 0.0, 0.0, 0.0, 0.0, ["face_out_of_bounds"]

        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        brightness = float(np.mean(gray))
        contrast = float(np.std(gray))

        issues: List[str] = []
        if blur_score < settings.quality_min_blur_laplacian:
            issues.append("blurry_face")
        if brightness < settings.quality_min_brightness:
            issues.append("too_dark")
        if brightness > settings.quality_max_brightness:
            issues.append("overexposed")
        if face_ratio < settings.quality_min_face_ratio:
            issues.append("face_too_small")

        is_usable = len(issues) == 0
        return is_usable, blur_score, brightness, contrast, face_ratio, issues

    def summarize_frames(self, frame_results: List[Tuple[bool, float, float, float, float, List[str]]], total_sampled: int) -> QualityMetrics:
        if not frame_results:
            return QualityMetrics(
                status="FAIL",
                blur_score=0.0,
                brightness=0.0,
                contrast=0.0,
                face_ratio=0.0,
                usable_frames=0,
                total_frames_sampled=total_sampled,
                issues=["no_face_detected"],
            )

        usable_count = sum(1 for r in frame_results if r[0])
        avg_blur = float(np.mean([r[1] for r in frame_results]))
        avg_bright = float(np.mean([r[2] for r in frame_results]))
        avg_contrast = float(np.mean([r[3] for r in frame_results]))
        avg_ratio = float(np.mean([r[4] for r in frame_results]))

        all_issues = sorted({issue for r in frame_results for issue in r[5]})
        status = "PASS" if usable_count >= min(settings.min_usable_frames, max(1, total_sampled)) else "FAIL"
        if status == "PASS":
            # Only report blocking issues if overall check fails
            all_issues = []

        return QualityMetrics(
            status=status,
            blur_score=round(avg_blur, 2),
            brightness=round(avg_bright, 2),
            contrast=round(avg_contrast, 2),
            face_ratio=round(avg_ratio, 4),
            usable_frames=usable_count,
            total_frames_sampled=total_sampled,
            issues=all_issues,
        )
