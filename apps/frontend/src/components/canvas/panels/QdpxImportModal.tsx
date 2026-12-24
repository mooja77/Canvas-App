import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { apiErrorMessage, canvasApi } from '../../../services/api';
import { useEscapeToClose } from '../../../hooks/useEscapeToClose';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import toast from 'react-hot-toast';

interface QdpxImportModalProps {
  canvasId: string;
  onClose: () => void;
  onImported: () => void;
}

const easierStudyTools = import.meta.env.VITE_EASE_QUALCANVAS_STUDY_TOOLS === 'true';

export default function QdpxImportModal({ canvasId, onClose, onImported }: QdpxImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEscapeToClose(onClose);
  useFocusTrap(dialogRef);

  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await canvasApi.importQdpx(canvasId, formData);
      const data = res.data;
      toast.success(data.message || 'QDPX imported successfully');
      onImported();
      onClose();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      if (easierStudyTools) {
        setError(
          'The project did not import. Check that you exported a project exchange file (.qdpx or .zip), then try again.',
        );
      } else {
        toast.error(
          apiErrorMessage(
            err,
            "We couldn't import that project file. Make sure it's a .qdpx or .zip export from NVivo or ATLAS.ti and try again.",
          ),
        );
      }
    } finally {
      setImporting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qdpx-import-title"
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl p-6 w-full max-w-md mx-4"
        style={easierStudyTools ? { maxHeight: '85dvh', overflowY: 'auto' } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="qdpx-import-title" className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {easierStudyTools ? 'Import a coding project' : 'Import QDPX File'}
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          {easierStudyTools
            ? 'Export a project exchange file (.qdpx) from your other coding tool. This adds its sources, codes and coded passages to this canvas.'
            : 'Import a REFI-QDA Project Exchange (.qdpx) file to add codes, sources, and codings to this canvas.'}
        </p>

        {easierStudyTools ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="min-h-11 w-full rounded-lg border-2 border-dashed border-gray-300 p-4 text-sm text-gray-700 hover:border-blue-400 dark:border-gray-600 dark:text-gray-200"
          >
            {file ? 'Choose a different file' : 'Choose a .qdpx or .zip file'}
          </button>
        ) : (
          <div
            className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-6 text-center cursor-pointer hover:border-blue-400 transition-colors"
            onClick={() => fileInputRef.current?.click()}
          >
            {file ? (
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">{file.name}</p>
                <p className="text-xs text-gray-500 mt-1">{(file.size / 1024).toFixed(1)} KB</p>
              </div>
            ) : (
              <p className="text-sm text-gray-500">Click to select a .qdpx or .zip file</p>
            )}
          </div>
        )}
        {easierStudyTools && file && (
          <p className="mt-2 break-all text-sm" role="status">
            {file.name}
          </p>
        )}
        {easierStudyTools && error && (
          <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">
            {error}
          </p>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".qdpx,.zip"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] || null);
            setError('');
          }}
        />

        <div className="flex justify-end gap-2 mt-6">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
          >
            Cancel
          </button>
          <button
            onClick={handleImport}
            style={easierStudyTools ? { minHeight: 44 } : undefined}
            disabled={!file || importing}
            className="px-4 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {importing ? 'Importing...' : easierStudyTools ? 'Import project' : 'Import'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
