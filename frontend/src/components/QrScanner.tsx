import { useEffect, useRef, useState } from "react";

type BarcodeDetectorResult = { rawValue?: string };
type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
};
type BarcodeDetectorConstructor = new (options: { formats: string[] }) => BarcodeDetectorInstance;

function getBarcodeDetector(): BarcodeDetectorConstructor | undefined {
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
}

export function QrScanner({
  onDetected,
  paused = false,
}: {
  onDetected: (value: string) => void;
  paused?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<BarcodeDetectorInstance | null>(null);
  const scanTimer = useRef<number | null>(null);
  const lastValue = useRef<{ value: string; at: number } | null>(null);
  const callbackRef = useRef(onDetected);
  const pausedRef = useRef(paused);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const [supported, setSupported] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    callbackRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && Boolean(getBarcodeDetector()));
  }, []);

  function stopStream(stream: MediaStream | null) {
    stream?.getTracks().forEach((track) => track.stop());
  }

  function stop() {
    if (scanTimer.current !== null) {
      window.clearTimeout(scanTimer.current);
      scanTimer.current = null;
    }
    stopStream(streamRef.current);
    streamRef.current = null;
    detectorRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (mountedRef.current) setRunning(false);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      startingRef.current = false;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function schedule() {
    if (!mountedRef.current || !streamRef.current) return;
    scanTimer.current = window.setTimeout(scan, 500);
  }

  async function scan() {
    const video = videoRef.current;
    const detector = detectorRef.current;
    const activeStream = streamRef.current;
    if (!mountedRef.current || !video || !detector || !activeStream) return;
    if (!pausedRef.current && video.readyState >= 2) {
      try {
        const results = await detector.detect(video);
        for (const result of results) {
          const value = result.rawValue?.trim();
          if (!value) continue;
          const now = Date.now();
          if (
            lastValue.current &&
            lastValue.current.value === value &&
            now - lastValue.current.at < 2500
          ) {
            continue;
          }
          lastValue.current = { value, at: now };
          callbackRef.current(value);
          break;
        }
      } catch {
        // A transient decode error must not stop the scanner loop.
      }
    }
    if (mountedRef.current && streamRef.current === activeStream) schedule();
  }

  async function start() {
    if (startingRef.current || running) return;
    startingRef.current = true;
    if (mountedRef.current) setError(null);
    if (!supported) {
      if (mountedRef.current) {
        setError("Brauzeringiz BarcodeDetector API'ni qo'llamaydi. Kodni qo'lda kiriting.");
      }
      startingRef.current = false;
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      // If unmounted or another start already won, do not leak this stream.
      if (!mountedRef.current || streamRef.current) {
        stopStream(stream);
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      if (!mountedRef.current || streamRef.current !== stream) {
        stopStream(stream);
        if (streamRef.current === stream) {
          streamRef.current = null;
          if (videoRef.current) videoRef.current.srcObject = null;
        }
        return;
      }
      const Detector = getBarcodeDetector();
      if (!Detector) {
        throw new Error("BarcodeDetector unavailable");
      }
      detectorRef.current = new Detector({ formats: ["qr_code"] });
      if (mountedRef.current) {
        setRunning(true);
        schedule();
      } else {
        stop();
      }
    } catch (err) {
      stopStream(stream);
      if (streamRef.current === stream) {
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
      }
      if (mountedRef.current) {
        setRunning(false);
        setError(
          err instanceof Error && err.name === "NotAllowedError"
            ? "Kamera ruxsati berilmadi."
            : "Kamerani ishga tushirib bo'lmadi.",
        );
      }
    } finally {
      startingRef.current = false;
    }
  }

  return (
    <div className="scanner">
      <div className={`scanner-view ${running ? "scanner-live" : ""}`}>
        <video ref={videoRef} muted playsInline />
        {!running ? (
          <div className="scanner-overlay">
            <span className="scanner-icon">[ ]</span>
            <p>QR kodni kameraga tuting</p>
            <small>Kamera faqat skanerlash vaqtida ishlaydi.</small>
          </div>
        ) : (
          <div className="scanner-frame" aria-hidden="true" />
        )}
      </div>
      {error ? <p className="field-error">{error}</p> : null}
      <div className="scanner-actions">
        {running ? (
          <button type="button" className="btn btn-danger" onClick={stop}>
            Kamerani to'xtatish
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={start} disabled={startingRef.current}>
            Kamerani yoqish
          </button>
        )}
        <span className="muted small">
          {supported
            ? running
              ? "Skaner faol ? kod avtomatik o'qiladi."
              : "Chrome/Edge kamera skanerini qo'llaydi."
            : "Qo'lda token kiritishdan foydalaning."}
        </span>
      </div>
    </div>
  );
}
