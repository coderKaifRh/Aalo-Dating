from pydantic_settings import BaseSettings


class AISettings(BaseSettings):
    model_version: str = "aalo-cv-v1.0"
    ai_model_path: str = "./models"
    liveness_model_path: str = "./models"
    auto_download_models: bool = True

    # Frame sampling & video limits
    max_sampled_frames: int = 16
    min_usable_frames: int = 3
    min_video_duration_ms: int = 1500
    max_video_duration_ms: int = 20000

    # Face detection & quality thresholds
    face_detection_min_confidence: float = 0.65
    quality_min_blur_laplacian: float = 30.0
    quality_min_brightness: float = 35.0
    quality_max_brightness: float = 235.0
    quality_min_face_ratio: float = 0.035

    # Calibrated SFace cosine similarity thresholds (not probabilities)
    face_match_high_threshold: float = 0.42
    face_match_low_threshold: float = 0.28

    # Liveness & anti-spoofing thresholds
    liveness_high_threshold: float = 0.68
    liveness_low_threshold: float = 0.42
    min_3d_depth_ratio: float = 0.025
    max_moire_energy_ratio: float = 0.38

    class Config:
        env_prefix = "AI_"
        case_sensitive = False


settings = AISettings()
