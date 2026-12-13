import { useEffect, useRef, useState } from "react";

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
    setSupported(typeof window !== "undefined" && "BarcodeDetector" in window);
  }, []);

  function stop() {
    if (scanTimer.current !== null) {
      window.clearTimeout(scanTimer.current);
      scanTimer.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    detectorRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setRunning(false);
  }

  useEffect(() => stop, []);

  function schedule() {
    scanTimer.current = window.setTimeout(scan, 500);
  }

  async function scan() {
    const video = videoRef.current;
    const detector = detectorRef.current;
    if (!video || !detector || !streamRef.current) return;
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
    if (streamRef.current) schedule();
  }

  async function start() {
    setError(null);
    if (!supported) {
      setError("Brauzeringiz BarcodeDetector API’ni qo‘llamaydi. Kodni qo‘lda kiriting.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      detectorRef.current = new window.BarcodeDetector!({ formats: ["qr_code"] });
      setRunning(true);
      schedule();
    } catch (err) {
      stop();
      setError(
        err instanceof Error && err.name === "NotAllowedError"
          ? "Kamera ruxsati berilmadi."
          : "Kamerani ishga tushirib bo‘lmadi.",
      );
    }
  }

  return (
    <div className="scanner">
      <div className={`scanner-view ${running ? "scanner-live" : ""}`}>
        <video ref={videoRef} muted playsInline />
        {!running ? (
          <div className="scanner-overlay">
            <span className="scanner-icon">⌗</span>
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
            Kamerani to‘xtatish
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={start}>
            Kamerani yoqish
          </button>
        )}
        <span className="muted small">
          {supported
            ? running
              ? "Skaner faol — kod avtomatik o‘qiladi."
              : "Chrome/Edge kamera skanerini qo‘llaydi."
            : "Qo‘lda token kiritishdan foydalaning."}
        </span>
      </div>
    </div>
  );
}
