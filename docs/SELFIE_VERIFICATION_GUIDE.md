# Aalo Tinder-Style AI Selfie Verification System

## 1. Architecture Overview

The verification system is split into three decoupled layers to keep expensive CV inference off the main API thread and protect biometric data:

1. **Frontend (`src/features/verification/SelfieVerificationFlow.tsx`)**:
   - Mobile-first guided video selfie capture using `navigator.mediaDevices.getUserMedia` and `MediaRecorder`.
   - Displays randomized 3-step liveness challenges (`LOOK_STRAIGHT`, `TURN_LEFT`, `TURN_RIGHT`, `SMILE`, `NOD`).
   - Integrated into **Settings** (`src/features/settings/SettingsPage.tsx`), **Profile** (`src/features/profiles/ProfilePage.tsx`), **Privacy Policy** (`src/features/landing/LegalPages.tsx`), and **Admin Dashboard** (`src/features/moderation/AdminVerificationQueue.tsx`).

2. **Verification API Server (`server/` — Node.js + Express + TypeScript + Prisma)**:
   - Authenticates users via Supabase JWT (`Authorization: Bearer <token>`) and enforces RBAC (`admin_roles`) for moderator endpoints.
   - Encrypts uploaded verification videos at rest with **AES-256-GCM** before storing in private object storage (`verification-videos`).
   - Validates MIME types against file magic bytes (`validateMagicBytes`) and enforces size, duration, session expiration, and rate limits.
   - Dispatches AI analysis asynchronously via `VerificationJobQueue` with bounded concurrency (`MAX_CONCURRENT_INFERENCE=2`).
   - Automatically purges expired biometric media every 30 minutes (`VERIFICATION_MEDIA_RETENTION_HOURS=24`).

3. **AI / Computer Vision Service (`ai-service/` — Python 3.12 + FastAPI + OpenCV + MediaPipe)**:
   - `FaceDetectionService`: Detects faces & 5-point landmarks via OpenCV YuNet (`face_detection_yunet_2023mar.onnx`) with MediaPipe fallback.
   - `FaceQualityService`: Evaluates Laplacian sharpness/blur, brightness, contrast, and face framing ratio.
   - `FaceEmbeddingService`: Extracts L2-normalized 128-D embeddings via OpenCV SFace (`face_recognition_sface_2021dec.onnx`).
   - `FaceMatchingService`: Compares live selfie frames against all eligible profile photos using calibrated cosine similarity thresholds (`0.42` high, `0.28` low).
   - `AntiSpoofingService`: Multi-signal Presentation Attack Detection (2D FFT moiré/screen-grid energy, 3D MediaPipe FaceMesh Z-depth relief, specular glare detection, and temporal motion consistency).
   - `LivenessDetectionService`: Combines randomized head-pose/expression challenge verification with anti-spoofing metrics.
   - `VerificationDecisionService`: Produces `VERIFIED`, `MANUAL_REVIEW`, or `NOT_VERIFIED` — never auto-rejecting on uncertain predictions.

---

## 2. AI Model Licensing & Commercial-Use Verification

| Component | License | Commercial Use | Notes |
| --- | --- | --- | --- |
| OpenCV (`opencv-python-headless`) | Apache 2.0 | Permitted | Core image/video decoding, FFT, Laplacian |
| OpenCV Zoo YuNet (`face_detection_yunet_2023mar.onnx`) | MIT | Permitted | Lightweight CPU-friendly face detector |
| OpenCV Zoo SFace (`face_recognition_sface_2021dec.onnx`) | MIT | Permitted | 128-D face recognition embeddings |
| MediaPipe FaceMesh / FaceDetection | Apache 2.0 | Permitted | 468-point 3D facial landmarks |
| ONNX Runtime | MIT | Permitted | Inference runtime |

*Note: InsightFace's pre-trained `buffalo_l` weights carry non-commercial research restrictions, so this system defaults to MIT-licensed OpenCV YuNet + SFace.*

---

## 3. Running Locally

### Step 1: Database Migration
Apply `supabase/migrations/0018_selfie_verification_v2.sql` to your Supabase PostgreSQL database.

### Step 2: Environment Variables
Copy `.env.example` to `.env` and fill in your Supabase keys and a 64-character hex `BIOMETRIC_ENCRYPTION_KEY`:
```bash
cp .env.example .env
```

### Step 3: Start the Python AI Service
```bash
cd ai-service
.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### Step 4: Start the Node.js Verification Server
```bash
cd server
npm run dev
```

### Step 5: Start the React Frontend
```bash
npm run dev
```

### Docker Compose (Backend + AI Service)
```bash
docker compose up --build
```

---

## 4. Security Assessment & Known Limitations

### Implemented Controls
- **Encryption at Rest & In Transit**: AES-256-GCM encryption for temporary verification videos; TLS/HTTPS in production.
- **Zero Public Biometric URLs**: Media is stored in private buckets/directories and streamed only to authenticated admins with `Cache-Control: no-store`.
- **MIME Spoofing & Upload Limits**: Magic-byte signature verification + 20 MB size cap + 20 s duration cap.
- **Ownership & RBAC**: Every session/media/status endpoint checks `session.user_id === req.user.id`; admin endpoints require `admin_roles` membership.
- **Data Minimization & Deletion**: Embeddings are computed ephemerally in memory during inference and never exposed via API; users can delete all verification data anytime via `DELETE /api/verification/data`.

### Known Limitations
1. **Virtual Cameras & OS-Level Video Injection**: Browser `MediaDevices.getUserMedia` cannot cryptographically attest that a video feed comes from physical camera hardware rather than a virtual camera driver (e.g., OBS VirtualCam).
2. **Advanced Real-Time Deepfakes**: Sophisticated real-time neural face-swapping over a live webcam can evade passive 2D frequency/landmark checks; uncertain cases should be routed to human moderators and supplemented with hardware-backed mobile attestation (e.g., Apple App Attest / Android Play Integrity) in native mobile apps.
3. **Dataset Calibration**: Thresholds (`face_match_high_threshold=0.42`, `liveness_high_threshold=0.68`) should be periodically recalibrated on a diverse, consented validation dataset before high-volume production rollout.
