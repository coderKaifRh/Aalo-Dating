import json
import os
import tempfile
from typing import List, Optional
import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile

from app.config import settings
from app.schemas import ChallengeSpec, VerificationAnalysisResponse
from app.services.face_detection import FaceDetectionService
from app.services.face_embedding import FaceEmbeddingService
from app.services.face_matching import FaceMatchingService
from app.services.face_quality import FaceQualityService
from app.services.liveness_detection import LivenessDetectionService
from app.services.model_registry import registry
from app.services.verification_decision import VerificationDecisionService

app = FastAPI(title="Aalo Biometric Verification AI Service", version="1.0.0")


@app.on_event("startup")
def warmup_models():
    registry.get_yunet((320, 320))
    registry.get_sface()
    registry.get_mp_face_mesh()

detection_service = FaceDetectionService()
quality_service = FaceQualityService()
embedding_service = FaceEmbeddingService()
matching_service = FaceMatchingService(detection_service, embedding_service)
liveness_service = LivenessDetectionService()
decision_service = VerificationDecisionService()


def _sample_video_frames(video_bytes: bytes, suffix: str = ".webm") -> List[np.ndarray]:
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(video_bytes)
        tmp_path = tmp.name

    frames: List[np.ndarray] = []
    try:
        cap = cv2.VideoCapture(tmp_path)
        if not cap.isOpened():
            return []
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if total_frames > 0:
            step = max(1, total_frames // settings.max_sampled_frames)
            idx = 0
            while len(frames) < settings.max_sampled_frames:
                cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                frames.append(frame)
                idx += step
        else:
            # Fallback for streams without frame count metadata (e.g. some WebM containers)
            raw_frames: List[np.ndarray] = []
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                raw_frames.append(frame)
                if len(raw_frames) >= 240:
                    break
            if raw_frames:
                step = max(1, len(raw_frames) // settings.max_sampled_frames)
                frames = raw_frames[::step][: settings.max_sampled_frames]
        cap.release()
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

    return frames


def _resize_for_inference(img: np.ndarray, max_dim: int = 640) -> np.ndarray:
    h, w = img.shape[:2]
    longest = max(h, w)
    if longest <= max_dim:
        return img
    scale = max_dim / float(longest)
    return cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


def _decode_image_bytes(data: bytes) -> Optional[np.ndarray]:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    return _resize_for_inference(img) if img is not None else None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model_version": settings.model_version,
    }


@app.post("/analyze-verification", response_model=VerificationAnalysisResponse)
async def analyze_verification(
    selfie_media: UploadFile = File(...),
    profile_photos: List[UploadFile] = File(...),
    challenges_json: str = Form("[]"),
):
    try:
        raw_challenges = json.loads(challenges_json)
        challenges = [ChallengeSpec(**c) for c in raw_challenges]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid challenges_json: {exc}")

    selfie_bytes = await selfie_media.read()
    if not selfie_bytes:
        raise HTTPException(status_code=400, detail="Empty selfie media")

    content_type = (selfie_media.content_type or "").lower()
    if content_type.startswith("image/"):
        img = _decode_image_bytes(selfie_bytes)
        frames = [img] if img is not None else []
    else:
        suffix = ".mp4" if "mp4" in content_type else ".webm"
        frames = _sample_video_frames(selfie_bytes, suffix=suffix)

    if not frames:
        raise HTTPException(status_code=422, detail="Could not decode any video frames from submitted media")

    frames = [_resize_for_inference(f) for f in frames]

    profile_images: List[np.ndarray] = []
    for p_file in profile_photos:
        p_bytes = await p_file.read()
        p_img = _decode_image_bytes(p_bytes)
        if p_img is not None:
            profile_images.append(p_img)

    if not profile_images:
        raise HTTPException(status_code=422, detail="No valid profile photos provided")

    face_boxes = []
    quality_frame_results = []
    selfie_embeddings: List[np.ndarray] = []
    face_count_max = 0
    single_face_frames = 0

    for frame in frames:
        boxes, raw = detection_service.detect_faces(frame)
        face_count_max = max(face_count_max, len(boxes))
        if len(boxes) == 1:
            single_face_frames += 1
            box = boxes[0]
            face_boxes.append(box)
            q_res = quality_service.evaluate_frame(frame, box)
            quality_frame_results.append(q_res)
            if q_res[0]:
                raw_row = raw[0] if raw is not None and len(raw) > 0 else None
                emb = embedding_service.extract_embedding(frame, box, raw_row)
                if emb is not None:
                    selfie_embeddings.append(emb)
        else:
            face_boxes.append(None)

    quality_metrics = quality_service.summarize_frames(quality_frame_results, len(frames))
    liveness_result = liveness_service.evaluate(frames, face_boxes, challenges)
    face_match_result = matching_service.match_against_profile_photos(selfie_embeddings, profile_images)

    return decision_service.decide(
        face_count_max=face_count_max,
        frames_with_single_face=single_face_frames,
        quality=quality_metrics,
        liveness=liveness_result,
        face_match=face_match_result,
    )
