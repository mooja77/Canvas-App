import { useState } from 'react';
import { apiErrorMessage, canvasApi } from '../../../services/api';
import toast from 'react-hot-toast';
import { useCanvasPlan } from '../../../hooks/useCanvasPlan';

interface QdpxExportButtonProps {
  canvasId: string;
}

export default function QdpxExportButton({ canvasId }: QdpxExportButtonProps) {
  const [exporting, setExporting] = useState(false);
  // `checkExportFormat('qdpx')` gates on the canvas OWNER's plan (M6).
  const effectivePlan = useCanvasPlan();

  const handleExport = async () => {
    if (effectivePlan === 'free') {
      toast.error(
        'NVivo / ATLAS.ti (.qdpx) export is available on Student, Pro, and Team plans. Visit Pricing to upgrade.',
      );
      return;
    }
    setExporting(true);
    try {
      const res = await canvasApi.exportQdpx(canvasId);
      const blob = new Blob([res.data], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'canvas-export.qdpx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('QDPX exported successfully');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(apiErrorMessage(err, "We couldn't export your project file. Try again in a moment."));
    } finally {
      setExporting(false);
    }
  };

  return (
    <button
      onClick={handleExport}
      disabled={exporting || effectivePlan === 'free'}
      className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 rounded hover:bg-purple-100 dark:hover:bg-purple-900/50 disabled:opacity-50 transition-colors"
      title="Export in the REFI-QDA interchange format (QDPX). Tested against NVivo 12 and ATLAS.ti 8 exports."
    >
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
      {exporting
        ? 'Exporting...'
        : effectivePlan === 'free'
          ? 'QDPX export — upgrade'
          : 'Export QDPX (NVivo / ATLAS.ti)'}
    </button>
  );
}
