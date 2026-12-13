import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function TicketQr({
  token,
  size = 220,
  showToken = true,
}: {
  token: string;
  size?: number;
  showToken?: boolean;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(token, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, size]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="ticket-qr">
      <div className="ticket-qr-frame">
        {dataUrl ? (
          <img src={dataUrl} alt="QR chipta" width={size} height={size} />
        ) : (
          <span className="muted small">QR yaratilmoqda…</span>
        )}
      </div>
      {showToken ? (
        <>
          <code className="ticket-token mono">{token}</code>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
            {copied ? "Nusxalandi ✓" : "Token nusxalash"}
          </button>
        </>
      ) : null}
    </div>
  );
}
