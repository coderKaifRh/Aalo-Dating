from typing import List, Optional, Tuple
import cv2
import numpy as np

from app.config import settings
from app.schemas import AntiSpoofMetrics, FaceBox
from app.services.model_registry import ModelRegistry, registry


class AntiSpoofingService:
    """Presentation Attack Detection (PAD) for printed photos, screen replays, and static/injected media."""

    def __init__(self, model_registry: Optional[ModelRegistry] = None):
        self.registry = model_registry or registry

    def _compute_moire_score(self, roi_gray: np.ndarray) -> float:
        """Detects periodic high-frequency screen grid / moire patterns via 2D FFT."""
        if roi_gray.size == 0 or roi_gray.shape[0] < 32 or roi_gray.shape[1] < 32:
            return 0.0
        resized = cv2.resize(roi_gray, (128, 128)).astype(np.float32)
        f = np.fft.fft2(resized)
        fshift = np.fft.fftshift(f)
        magnitude = np.abs(fshift)

        h, w = magnitude.shape
        cy, cx = h // 2, w // 2
        y, x = np.ogrid[:h, :w]
        dist = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)

        # Mid-to-high frequency band where LCD/OLED pixel grids and moire peaks appear
        high_band = (dist >= 18) & (dist <= 58)
        total_energy = float(np.sum(magnitude)) + 1e-6
        high_energy = float(np.sum(magnitude[high_band]))
        ratio = high_energy / total_energy
        return round(min(1.0, max(0.0, ratio)), 4)

    def _compute_specular_score(self, roi_bgr: np.ndarray) -> float:
        """Measures unnatural over-saturated glare patches common on glossy prints or screens."""
        if roi_bgr.size == 0:
            return 0.0
        hsv = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2HSV)
        v_channel = hsv[:, :, 2]
        s_channel = hsv[:, :, 1]
        glare_mask = (v_channel > 245) & (s_channel < 35)
        glare_ratio = float(np.mean(glare_mask))
        return round(min(1.0, glare_ratio * 5.0), 4)

    def _compute_3d_depth_and_pose(self, image_bgr: np.ndarray) -> Tuple[float, Optional[Tuple[float, float, float, float]]]:
        """
        Extracts 3D facial geometry depth variance and approximate (yaw, pitch, smile_ratio, ear)
        using MediaPipe 468-point FaceMesh.
        """
        mesh = self.registry.get_mp_face_mesh()
        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
        res = mesh.process(rgb)
        if not res.multi_face_landmarks:
            return 0.0, None

        lm = res.multi_face_landmarks[0].landmark
        # Nose tip (1), left cheek/ear (234), right cheek/ear (454), chin (152), forehead (10)
        z_vals = np.array([p.z for p in lm], dtype=np.float32)
        depth_std = float(np.std(z_vals))

        # Normalized yaw: nose x relative to midpoint of outer cheeks (234, 454)
        nose_x = lm[1].x
        left_x = lm[234].x
        right_x = lm[454].x
        face_width = max(1e-4, abs(right_x - left_x))
        yaw = (nose_x - (left_x + right_x) / 2.0) / face_width

        # Normalized pitch: nose y relative to forehead (10) and chin (152)
        nose_y = lm[1].y
        top_y = lm[10].y
        chin_y = lm[152].y
        face_height = max(1e-4, abs(chin_y - top_y))
        pitch = (nose_y - (top_y + chin_y) / 2.0) / face_height

        # Smile ratio: mouth width (61, 291) / face width
        mouth_w = abs(lm[291].x - lm[61].x)
        smile_ratio = mouth_w / face_width

        # Eye openness ratio (vertical / horizontal for left eye 159, 145, 33, 133)
        eye_v = abs(lm[159].y - lm[145].y)
        eye_h = max(1e-4, abs(lm[133].x - lm[33].x))
        ear = eye_v / eye_h

        return depth_std, (yaw, pitch, smile_ratio, ear)

    def evaluate(
        self,
        frames_bgr: List[np.ndarray],
        face_boxes: List[Optional[FaceBox]],
    ) -> Tuple[AntiSpoofMetrics, List[Optional[Tuple[float, float, float, float]]]]:
        moire_scores: List[float] = []
        specular_scores: List[float] = []
        depth_stds: List[float] = []
        poses: List[Optional[Tuple[float, float, float, float]]] = []
        frame_diffs: List[float] = []

        prev_gray: Optional[np.ndarray] = None

        for frame, box in zip(frames_bgr, face_boxes):
            gray_full = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            small_gray = cv2.resize(gray_full, (160, 120))
            if prev_gray is not None:
                diff = float(np.mean(np.abs(small_gray.astype(np.float32) - prev_gray.astype(np.float32))))
                frame_diffs.append(diff)
            prev_gray = small_gray

            if box is not None:
                h, w = frame.shape[:2]
                x1, y1 = max(0, box.x), max(0, box.y)
                x2, y2 = min(w, box.x + box.w), min(h, box.y + box.h)
                roi = frame[y1:y2, x1:x2]
                roi_gray = gray_full[y1:y2, x1:x2]
                moire_scores.append(self._compute_moire_score(roi_gray))
                specular_scores.append(self._compute_specular_score(roi))

            depth_std, pose = self._compute_3d_depth_and_pose(frame)
            if depth_std > 0:
                depth_stds.append(depth_std)
            poses.append(pose)

        avg_moire = float(np.mean(moire_scores)) if moire_scores else 0.0
        avg_specular = float(np.mean(specular_scores)) if specular_scores else 0.0
        avg_depth = float(np.mean(depth_stds)) if depth_stds else 0.0

        # Motion consistency: reject completely static frozen frames (diff < 0.35) or extreme splicing jumps
        if frame_diffs:
            mean_diff = float(np.mean(frame_diffs))
            max_diff = float(np.max(frame_diffs))
            if mean_diff < 0.35:
                motion_consistency = 0.1
            elif max_diff > 55.0:
                motion_consistency = 0.35
            else:
                motion_consistency = min(1.0, 0.55 + (mean_diff / 15.0) * 0.45)
        else:
            motion_consistency = 0.2

        flags: List[str] = []
        risk = 0.0

        if avg_moire > settings.max_moire_energy_ratio:
            flags.append("screen_moire_detected")
            risk += 0.35
        if avg_specular > 0.25:
            flags.append("specular_glare_detected")
            risk += 0.20
        if depth_stds and avg_depth < settings.min_3d_depth_ratio:
            flags.append("low_3d_depth_relief")
            risk += 0.35
        if motion_consistency < 0.4:
            flags.append("abnormal_motion_consistency")
            risk += 0.35

        risk = round(min(1.0, max(0.0, risk)), 4)

        metrics = AntiSpoofMetrics(
            spoof_risk_score=risk,
            moire_score=round(avg_moire, 4),
            depth_3d_variance=round(avg_depth, 4),
            specular_score=round(avg_specular, 4),
            motion_consistency_score=round(motion_consistency, 4),
            flags=flags,
        )
        return metrics, poses
