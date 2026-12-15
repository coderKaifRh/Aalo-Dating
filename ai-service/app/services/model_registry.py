import os
import urllib.request
from pathlib import Path
from typing import Optional
import cv2
import mediapipe as mp

from app.config import settings

YUNET_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
SFACE_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx"

YUNET_FILENAME = "face_detection_yunet_2023mar.onnx"
SFACE_FILENAME = "face_recognition_sface_2021dec.onnx"


class ModelRegistry:
    """Loads and caches MIT/Apache-2.0 licensed CV models."""

    def __init__(self, model_dir: Optional[str] = None, auto_download: Optional[bool] = None):
        self.model_dir = Path(model_dir or settings.ai_model_path)
        self.auto_download = settings.auto_download_models if auto_download is None else auto_download
        self._yunet: Optional[cv2.FaceDetectorYN] = None
        self._sface: Optional[cv2.FaceRecognizerSF] = None
        self._mp_face_mesh = None
        self._mp_face_detection = None

    def ensure_model_file(self, filename: str, url: str) -> Optional[Path]:
        self.model_dir.mkdir(parents=True, exist_ok=True)
        target = self.model_dir / filename
        if target.exists() and target.stat().st_size > 10000:
            return target
        if not self.auto_download:
            return None
        try:
            urllib.request.urlretrieve(url, str(target))
            if target.exists() and target.stat().st_size > 10000:
                return target
        except Exception:
            if target.exists():
                target.unlink(missing_ok=True)
        return None

    def get_yunet(self, input_size=(320, 320)) -> Optional[cv2.FaceDetectorYN]:
        if self._yunet is None:
            path = self.ensure_model_file(YUNET_FILENAME, YUNET_URL)
            if path is not None:
                self._yunet = cv2.FaceDetectorYN.create(
                    str(path),
                    "",
                    input_size,
                    settings.face_detection_min_confidence,
                    0.3,
                    5000,
                )
        if self._yunet is not None:
            self._yunet.setInputSize(input_size)
        return self._yunet

    def get_sface(self) -> Optional[cv2.FaceRecognizerSF]:
        if self._sface is None:
            path = self.ensure_model_file(SFACE_FILENAME, SFACE_URL)
            if path is not None:
                self._sface = cv2.FaceRecognizerSF.create(str(path), "")
        return self._sface

    def get_mp_face_mesh(self):
        if self._mp_face_mesh is None:
            self._mp_face_mesh = mp.solutions.face_mesh.FaceMesh(
                static_image_mode=False,
                max_num_faces=2,
                refine_landmarks=False,
                min_detection_confidence=0.5,
                min_tracking_confidence=0.5,
            )
        return self._mp_face_mesh

    def get_mp_face_detection(self):
        if self._mp_face_detection is None:
            self._mp_face_detection = mp.solutions.face_detection.FaceDetection(
                model_selection=0,
                min_detection_confidence=settings.face_detection_min_confidence,
            )
        return self._mp_face_detection


registry = ModelRegistry()
