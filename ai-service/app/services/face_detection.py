from typing import List, Optional, Tuple
import cv2
import numpy as np

from app.config import settings
from app.schemas import FaceBox
from app.services.model_registry import ModelRegistry, registry


class FaceDetectionService:
    """Detects faces and landmarks using OpenCV YuNet (MIT) with MediaPipe fallback (Apache-2.0)."""

    def __init__(self, model_registry: Optional[ModelRegistry] = None):
        self.registry = model_registry or registry

    def detect_faces(self, image_bgr: np.ndarray) -> Tuple[List[FaceBox], Optional[np.ndarray]]:
        """Returns detected FaceBox list and raw YuNet detection matrix (if YuNet used)."""
        if image_bgr is None or image_bgr.size == 0:
            return [], None

        h, w = image_bgr.shape[:2]
        yunet = self.registry.get_yunet((w, h))
        if yunet is not None:
            _, raw_faces = yunet.detect(image_bgr)
            if raw_faces is None or len(raw_faces) == 0:
                return [], None
            boxes: List[FaceBox] = []
            for row in raw_faces:
                conf = float(row[14])
                if conf < settings.face_detection_min_confidence:
                    continue
                bx, by, bw, bh = int(max(0, row[0])), int(max(0, row[1])), int(row[2]), int(row[3])
                landmarks = [
                    [float(row[4]), float(row[5])],
                    [float(row[6]), float(row[7])],
                    [float(row[8]), float(row[9])],
                    [float(row[10]), float(row[11])],
                    [float(row[12]), float(row[13])],
                ]
                boxes.append(FaceBox(x=bx, y=by, w=bw, h=bh, confidence=conf, landmarks=landmarks))
            return boxes, raw_faces

        # MediaPipe fallback
        mp_det = self.registry.get_mp_face_detection()
        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
        result = mp_det.process(rgb)
        if not result.detections:
            return [], None

        boxes = []
        for det in result.detections:
            conf = float(det.score[0]) if det.score else 0.0
            if conf < settings.face_detection_min_confidence:
                continue
            rel = det.location_data.relative_bounding_box
            bx = int(max(0, rel.xmin * w))
            by = int(max(0, rel.ymin * h))
            bw = int(min(w - bx, rel.width * w))
            bh = int(min(h - by, rel.height * h))
            boxes.append(FaceBox(x=bx, y=by, w=bw, h=bh, confidence=conf))
        return boxes, None
