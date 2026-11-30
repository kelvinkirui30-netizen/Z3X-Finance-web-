import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrCodeCanvasProps {
  value: string;
  title: string;
  fileName: string;
  size?: number;
}

export function QrCodeCanvas({
  value,
  title,
  fileName,
  size = 220,
}: QrCodeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;
    void QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0F17',
        light: '#FFFFFF',
      },
    });
  }, [value, size]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${fileName}.png`;
    anchor.click();
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="bg-white p-3 rounded-lg border border-slate-700/60">
        <canvas
          ref={canvasRef}
          aria-label={title}
          className="block max-w-full h-auto"
        />
      </div>
      <button
        type="button"
        onClick={handleDownload}
        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors min-h-[40px]"
      >
        <Download className="w-3.5 h-3.5" />
        Download QR PNG
      </button>
    </div>
  );
}
