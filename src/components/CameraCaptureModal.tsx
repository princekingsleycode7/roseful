import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, RefreshCw, Upload, X } from 'lucide-react';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (dataUrl: string, width: number, height: number) => void;
  onChooseFile: () => void;
  keepOpenAfterCapture?: boolean;
  queueSummary?: string;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  onClose,
  onCapture,
  onChooseFile,
  keepOpenAfterCapture = false,
  queueSummary,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isReady, setIsReady] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sessionShots, setSessionShots] = useState(0);
  const [flashActive, setFlashActive] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setIsReady(false);
      setErrorMsg('');
      setSessionShots(0);
      setFlashActive(false);
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      setIsStarting(true);
      setIsReady(false);
      setErrorMsg('');
      stopStream();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setErrorMsg(
            'Camera access is not available in this browser or context. You can upload a photo from your device instead.'
          );
          setIsStarting(false);
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay fallback handled by muted + playsInline; metadata listener sets ready.
          });
        }
        setIsReady(true);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            'Camera permission was denied. Allow camera access in your browser settings, or upload a photo from your device.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(
            'No camera was detected on this device. You can upload a photo from your files instead.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setErrorMsg(
            'The camera is currently busy in another app. Close it and try again, or upload a photo from your device.'
          );
        } else {
          setErrorMsg(
            err instanceof Error
              ? `Could not open the camera: ${err.message}`
              : 'Could not open the camera. You can upload a photo from your device instead.'
          );
        }
      } finally {
        if (!cancelled) setIsStarting(false);
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleTakePhoto = () => {
    const video = videoRef.current;
    if (!video || !isReady) return;
    const srcW = video.videoWidth || 1280;
    const srcH = video.videoHeight || 720;
    const maxDim = 1920;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setErrorMsg('Could not capture frame from camera.');
      return;
    }

    ctx.drawImage(video, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    if (keepOpenAfterCapture) {
      setSessionShots((c) => c + 1);
      setFlashActive(true);
      window.setTimeout(() => setFlashActive(false), 180);
      onCapture(dataUrl, targetW, targetH);
      return;
    }
    stopStream();
    onCapture(dataUrl, targetW, targetH);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141517]/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="In-app camera capture"
    >
      <div className="w-full max-w-lg rounded-[26px] bg-[#141517] text-white overflow-hidden shadow-2xl border border-white/10">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="font-display text-base font-bold">
              {keepOpenAfterCapture ? 'Batch Photo Capture' : 'Take Photo'}
            </h3>
            <p className="text-xs text-[#a6aab3]">
              {queueSummary || 'Frame the notebook page or score sheet clearly in good light.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Close camera"
            className="w-9 h-9 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 text-white clasra-transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Viewfinder */}
        <div className="relative bg-black aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
          {!errorMsg ? (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={() => setIsReady(true)}
                className={`w-full h-full object-cover ${isReady ? 'opacity-100' : 'opacity-0'}`}
              />
              {isReady && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-6 rounded-2xl border border-white/45"
                />
              )}
              {flashActive && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/75" />
              )}
              {keepOpenAfterCapture && sessionShots > 0 && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#0f1117]/85 border border-white/20 px-3.5 py-1 text-[11px] font-semibold text-[#cdf3da]">
                  {sessionShots} captured · processing in background
                </div>
              )}
              {isStarting && !isReady && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[#c5c9d2]">
                  <Camera className="w-7 h-7 animate-pulse text-[var(--clasra-sky-cta)]" />
                  <span>Opening camera...</span>
                </div>
              )}
            </>
          ) : (
            <div className="p-6 text-center max-w-sm space-y-4">
              <div className="w-11 h-11 rounded-full bg-white/10 mx-auto flex items-center justify-center">
                <AlertCircle className="w-5 h-5 text-[var(--clasra-sky-cta)]" />
              </div>
              <p className="text-sm text-[#e4e7ec] leading-relaxed">{errorMsg}</p>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onClose();
                  onChooseFile();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-5 py-2.5 text-xs font-bold hover:brightness-95"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload photo instead
              </button>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-5 py-4 flex items-center justify-between gap-3 bg-[#141517]">
          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            disabled={isStarting}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-40"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Switch camera
          </button>

          <button
            type="button"
            onClick={handleTakePhoto}
            disabled={!isReady || Boolean(errorMsg)}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-6 py-2.5 text-xs font-bold hover:brightness-95 disabled:opacity-40"
          >
            <Camera className="w-4 h-4" />
            {keepOpenAfterCapture ? 'Snap Page' : 'Capture'}
          </button>

          {keepOpenAfterCapture ? (
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#0f1117] px-4 py-2 text-xs font-bold hover:bg-white/90"
            >
              Done{sessionShots > 0 ? ` (${sessionShots})` : ''}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
                onChooseFile();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
