from typing import Optional
import cv2
import numpy as np

from app.schemas import FaceBox
from app.services.model_registry import ModelRegistry, registry


class FaceEmbeddingService:
    """Generates L2-normalized facial embeddings using OpenCV SFace (MIT License)."""

    def __init__(self, model_registry: Optional[ModelRegistry] = None):
        self.registry = model_registry or registry

    def extract_embedding(
        self,
        image_bgr: np.ndarray,
        face: FaceBox,
        raw_yunet_row: Optional[np.ndarray] = None,
    ) -> Optional[np.ndarray]:
        sface = self.registry.get_sface()
        if sface is None:
            raise RuntimeError(
                "SFace ONNX model is not available. Ensure face_recognition_sface_2021dec.onnx is present in AI_MODEL_PATH."
            )

        if raw_yunet_row is not None:
            aligned = sface.alignCrop(image_bgr, raw_yunet_row)
        else:
            # Construct synthetic 15-element YuNet row from FaceBox if landmarks came from fallback
            h, w = image_bgr.shape[:2]
            x1 = max(0, face.x)
            y1 = max(0, face.y)
            x2 = min(w, face.x + face.w)
            y2 = min(h, face.y + face.h)
            crop = image_bgr[y1:y2, x1:x2]
            if crop.size == 0:
                return None
            aligned = cv2.resize(crop, (112, 112))

        feat = sface.feature(aligned)
        vec = feat.flatten().astype(np.float32)
        norm = float(np.linalg.norm(vec))
        if norm < 1e-8:
            return None
        return vec / norm

    @staticmethod
    def cosine_similarity(emb_a: np.ndarray, emb_b: np.ndarray) -> float:
        """Computes cosine similarity in [-1.0, 1.0]. Not a probability."""
        norm_a = float(np.linalg.norm(emb_a))
        norm_b = float(np.linalg.norm(emb_b))
        if norm_a < 1e-8 or norm_b < 1e-8:
            return 0.0
        sim = float(np.dot(emb_a, emb_b) / (norm_a * norm_b))
        return max(-1.0, min(1.0, sim))
