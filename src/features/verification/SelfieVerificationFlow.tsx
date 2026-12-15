import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import { motion } from 'framer-motion';
import {
  VerificationChallenge,
  VerificationStatusResponse,
  verificationService,
} from '@/services/verificationService';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';

interface SelfieVerificationFlowProps {
  onVerified?: () => void;
}

const MAX_CLIENT_VIDEO_BYTES = 20 * 1024 * 1024;
const MIN_DURATION_MS = 2000;
const STEP_DURATION_MS = 2200;

function pickSupportedMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

export const SelfieVerificationFlow: React.FC<SelfieVerificationFlowProps> = ({ onVerified }) => {
  const { profile, refreshProfile } = useAuth();
  const { notify } = useToast();

  const [statusData, setStatusData] = useState<VerificationStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [step, setStep] = useState<'overview' | 'camera' | 'uploading' | 'processing' | 'result'>('overview');

  const [consentChecked, setConsentChecked] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [challenges, setChallenges] = useState<VerificationChallenge[]>([]);
  const [activeChallengeIdx, setActiveChallengeIdx] = useState(0);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordProgress, setRecordProgress] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordStartRef = useRef<number>(0);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const res = await verificationService.getStatus();
      setStatusData(res);
      if (res.status === 'PROCESSING') {
        setStep('processing');
      } else if (res.status === 'VERIFIED' || res.status === 'MANUAL_REVIEW' || res.status === 'FAILED') {
        setStep('result');
        if (res.status === 'VERIFIED') {
          await refreshProfile();
          onVerified?.();
        }
      }
    } catch {
      // Backend might be offline in local frontend-only preview; keep graceful overview
      setStatusData({
        status: profile?.is_verified ? 'VERIFIED' : 'NOT_STARTED',
        session: null,
        result: null,
        maxRetries: 5,
      });
    } finally {
      setLoadingStatus(false);
    }
  }, [onVerified, profile?.is_verified, refreshProfile]);

  useEffect(() => {
    void loadStatus();
    return () => {
      stopCamera();
    };
  }, [loadStatus, stopCamera]);

  // Attach active MediaStream once the camera <video> element mounts
  useEffect(() => {
    if (step !== 'camera' || !streamRef.current || !videoRef.current) return;
    const videoEl = videoRef.current;
    if (videoEl.srcObject !== streamRef.current) {
      videoEl.srcObject = streamRef.current;
      void videoEl.play().catch(() => undefined);
    }
  }, [step, cameraReady]);

  // Poll while backend AI service processes the submitted video
  useEffect(() => {
    if (step !== 'processing') return;
    const timer = setInterval(() => {
      void loadStatus();
    }, 2000);
    return () => clearInterval(timer);
  }, [step, loadStatus]);

  const requestCamera = async () => {
    setCameraError(null);
    setCameraReady(false);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Your browser or device does not support live camera capture.');
      return;
    }
    if (!pickSupportedMimeType()) {
      setCameraError('Video recording (MediaRecorder) is not supported in this browser.');
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 720 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied. Please allow camera access in your browser settings and retry.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('No front-facing camera was found on this device.');
      } else {
        setCameraError('Unable to access camera. Close other apps using the camera and retry.');
      }
    }
  };

  const handleStart = async (isRetry = false) => {
    if (!isRetry && !consentChecked) {
      notify('Please accept the biometric processing consent first.', 'info');
      return;
    }
    setActionBusy(true);
    try {
      const started = isRetry
        ? await verificationService.retrySession()
        : await verificationService.startSession(true);
      setSessionId(started.sessionId);
      setChallenges(started.challenges);
      setActiveChallengeIdx(0);
      setStep('camera');
      await requestCamera();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start verification session', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleUploadAndSubmit = async (blob: Blob, durationMs: number) => {
    if (!sessionId) return;
    if (durationMs < MIN_DURATION_MS) {
      notify('Video was too short. Please follow all on-screen prompts.', 'error');
      return;
    }
    if (blob.size > MAX_CLIENT_VIDEO_BYTES) {
      notify('Video exceeds maximum allowed file size (20 MB).', 'error');
      return;
    }

    setStep('uploading');
    stopCamera();
    try {
      await verificationService.uploadMedia(sessionId, blob, durationMs);
      await verificationService.submitSession(sessionId);
      setStep('processing');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed', 'error');
      setStep('overview');
    }
  };

  const startGuidedRecording = () => {
    if (!streamRef.current || !cameraReady || recording) return;
    const mimeType = pickSupportedMimeType();
    if (!mimeType) {
      setCameraError('No supported video codec available.');
      return;
    }

    chunksRef.current = [];
    const recorder = new MediaRecorder(streamRef.current, { mimeType });
    recorderRef.current = recorder;
    recordStartRef.current = Date.now();
    setRecording(true);
    setActiveChallengeIdx(0);
    setRecordProgress(0);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      setRecording(false);
      const durationMs = Date.now() - recordStartRef.current;
      const baseMime = mimeType.split(';')[0];
      const blob = new Blob(chunksRef.current, { type: baseMime });
      void handleUploadAndSubmit(blob, durationMs);
    };

    recorder.start(250);

    const totalChallenges = Math.max(1, challenges.length);
    const totalMs = totalChallenges * STEP_DURATION_MS;
    const interval = setInterval(() => {
      const elapsed = Date.now() - recordStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));
      setRecordProgress(pct);
      const nextIdx = Math.min(totalChallenges - 1, Math.floor(elapsed / STEP_DURATION_MS));
      setActiveChallengeIdx(nextIdx);
      if (elapsed >= totalMs) {
        clearInterval(interval);
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }
    }, 100);
  };

  const handleDeleteBiometricData = async () => {
    setActionBusy(true);
    try {
      await verificationService.deleteMyBiometricData();
      notify('Your verification media and biometric records have been deleted.', 'success');
      setStep('overview');
      await loadStatus();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete verification data', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  if (loadingStatus) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500 py-4">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking verification status...
      </div>
    );
  }

  const currentStatus = profile?.is_verified ? 'VERIFIED' : statusData?.status || 'NOT_STARTED';

  return (
    <div className="space-y-4">
      {/* Status Banner */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center ${
              currentStatus === 'VERIFIED'
                ? 'bg-sky-100 text-sky-600'
                : currentStatus === 'MANUAL_REVIEW' || currentStatus === 'PROCESSING'
                  ? 'bg-amber-100 text-amber-600'
                  : currentStatus === 'FAILED'
                    ? 'bg-rose-100 text-rose-600'
                    : 'bg-slate-200 text-slate-600'
            }`}
          >
            {currentStatus === 'VERIFIED' ? (
              <ShieldCheck className="w-5 h-5" />
            ) : currentStatus === 'MANUAL_REVIEW' || currentStatus === 'PROCESSING' ? (
              <Clock className="w-5 h-5" />
            ) : currentStatus === 'FAILED' ? (
              <XCircle className="w-5 h-5" />
            ) : (
              <Camera className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Verification Status
            </p>
            <p className="text-sm font-bold text-slate-900">
              {currentStatus === 'VERIFIED' && 'Verified Profile'}
              {currentStatus === 'NOT_STARTED' && 'Not Verified'}
              {currentStatus === 'IN_PROGRESS' && 'Session In Progress'}
              {currentStatus === 'PROCESSING' && 'Analyzing Video...'}
              {currentStatus === 'MANUAL_REVIEW' && 'Pending Moderator Review'}
              {currentStatus === 'FAILED' && 'Not Verified'}
              {currentStatus === 'EXPIRED' && 'Session Expired'}
            </p>
          </div>
        </div>
        {currentStatus === 'VERIFIED' && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500 px-3 py-1 text-xs font-semibold text-white">
            <CheckCircle2 className="w-3.5 h-3.5" /> Verified
          </span>
        )}
      </div>

      {/* Step 1: Overview & Informed Consent */}
      {step === 'overview' && currentStatus !== 'VERIFIED' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-100 bg-white p-4 space-y-2 text-xs text-slate-600">
            <p className="font-semibold text-slate-800 text-sm">How Selfie Verification Works</p>
            <p>
              1. Record a short (~6 second) live video selfie following randomized head/pose prompts.
            </p>
            <p>
              2. Our anti-spoofing engine confirms you are a real live person (not a photo or screen replay).
            </p>
            <p>
              3. Your facial features are compared against your profile photos to confirm identity.
            </p>
            <div className="mt-2 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-slate-600">
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                <strong>Biometric Privacy:</strong> Your video is encrypted at rest, never publicly visible, automatically deleted within 24 hours, and never used for advertising or cross-service tracking.
              </span>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-rose-500 focus:ring-rose-500"
            />
            <span>
              I consent to temporary biometric processing of my selfie video to verify my identity on Aalo, as described in the{' '}
              <a href="/privacy" className="text-rose-500 underline font-medium">
                Privacy Policy
              </a>
              .
            </span>
          </label>

          <button
            type="button"
            disabled={!consentChecked || actionBusy}
            onClick={() => void handleStart(false)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold text-white gradient-brand shadow-md disabled:opacity-50"
          >
            {actionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4" />}
            Start Selfie Verification
          </button>
        </div>
      )}

      {/* Step 2 & 3: Camera Permission & Guided Live Video Capture */}
      {step === 'camera' && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-950 p-4 text-white">
          <div className="relative mx-auto aspect-[3/4] max-w-xs overflow-hidden rounded-3xl bg-slate-900 border-2 border-white/20">
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover -scale-x-100"
            />
            {/* Oval Face Guide */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`h-64 w-48 rounded-full border-2 transition-colors ${
                  recording ? 'border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]' : 'border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]'
                }`}
              />
            </div>

            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-5 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="text-xs text-slate-200">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => void requestCamera()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-slate-900"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry Camera
                </button>
              </div>
            )}
          </div>

          {/* Randomized Challenge Prompt */}
          <div className="text-center space-y-2">
            <p className="text-xs uppercase tracking-wider text-emerald-300 font-semibold">
              {recording
                ? `Step ${activeChallengeIdx + 1} of ${challenges.length}`
                : 'Position your face inside the oval'}
            </p>
            <p className="text-base font-bold">
              {challenges[activeChallengeIdx]?.instruction || 'Look directly at the camera'}
            </p>
            <p className="text-xs text-slate-400">
              Keep your face well-lit and remove sunglasses or hats.
            </p>
          </div>

          {/* Progress Bar */}
          {recording && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all duration-150"
                style={{ width: `${recordProgress}%` }}
              />
            </div>
          )}

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={!cameraReady || recording}
              onClick={startGuidedRecording}
              className="inline-flex items-center gap-2 rounded-full bg-rose-500 hover:bg-rose-600 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {recording ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Recording...
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4" /> Begin Guided Capture
                </>
              )}
            </button>
            {!recording && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setStep('overview');
                }}
                className="rounded-full border border-white/20 px-4 py-2 text-xs text-slate-300 hover:bg-white/10"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {/* Step 4 & 5: Uploading / Processing */}
      {(step === 'uploading' || step === 'processing') && (
        <div className="rounded-2xl border border-slate-100 bg-white p-6 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-rose-500 mx-auto" />
          <p className="font-semibold text-slate-900">
            {step === 'uploading' ? 'Encrypting & Uploading Video...' : 'Verifying Liveness & Face Match...'}
          </p>
          <p className="text-xs text-slate-500">
            We are checking liveness signals and comparing against your profile photos. This takes a few seconds.
          </p>
        </div>
      )}

      {/* Step 6: Result Screen */}
      {step === 'result' && (
        <div className="rounded-2xl border border-slate-100 bg-white p-5 space-y-3">
          {currentStatus === 'VERIFIED' && (
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="flex items-start gap-3 text-emerald-700"
            >
              <Sparkles className="w-6 h-6 text-sky-500 shrink-0" />
              <div>
                <p className="font-bold text-slate-900">Your Profile Is Verified!</p>
                <p className="text-xs text-slate-600 mt-1">
                  Your blue verified badge is now displayed on your profile and discovery cards.
                </p>
              </div>
            </motion.div>
          )}

          {currentStatus === 'MANUAL_REVIEW' && (
            <div className="flex items-start gap-3">
              <Clock className="w-6 h-6 text-amber-500 shrink-0" />
              <div>
                <p className="font-bold text-slate-900">Additional Review Required</p>
                <p className="text-xs text-slate-600 mt-1">
                  {statusData?.result?.reviewReason ||
                    'Our automated system could not make a high-confidence decision. A safety moderator will review your submission shortly.'}
                </p>
              </div>
            </div>
          )}

          {(currentStatus === 'FAILED' || currentStatus === 'EXPIRED') && (
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <XCircle className="w-6 h-6 text-rose-500 shrink-0" />
                <div>
                  <p className="font-bold text-slate-900">Verification Could Not Be Completed</p>
                  <p className="text-xs text-slate-600 mt-1">
                    {statusData?.session?.failureReason ||
                      statusData?.result?.reviewReason ||
                      'Please ensure good lighting, remove obstructions, and follow all head movement prompts.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleStart(true)}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold text-white gradient-brand"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Try Again
              </button>
            </div>
          )}
        </div>
      )}

      {/* User Biometric Data Deletion Control */}
      {statusData?.session && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handleDeleteBiometricData()}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-rose-600 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete my verification media & data
          </button>
        </div>
      )}
    </div>
  );
};
