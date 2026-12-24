import { useState, useRef, useCallback } from 'react';
import { useEscapeToClose } from '../../../hooks/useEscapeToClose';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

interface Props {
  onSubmit: (title: string, content: string) => Promise<void>;
  onClose: () => void;
}

export default function TranscriptUploadModal({ onSubmit, onClose }: Props) {
  // Keep Tab inside the dialog and give focus back to the trigger on close.
  const dialogRef = useRef<HTMLDivElement>(null);
  const typed = useRef(false);
  const closeUnlessTyped = useCallback(() => {
    if (!typed.current) onClose();
  }, [onClose]);
  useFocusTrap(dialogRef);
  useEscapeToClose(closeUnlessTyped);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSubmitting(true);
    try {
      await onSubmit(title.trim(), content.trim());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={closeUnlessTyped}
      onInput={() => {
        typed.current = true;
      }}
      onChange={() => {
        typed.current = true;
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="transcript-upload-title"
        className="modal-content w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl backdrop-blur-xl ring-1 ring-black/5 dark:bg-gray-800"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="transcript-upload-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          Add Transcript
        </h3>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Paste or type your interview transcript below.</p>
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="label" htmlFor="transcript-title">
              Title
              <span aria-hidden="true" className="ml-0.5 text-red-500">
                *
              </span>
            </label>
            <input
              id="transcript-title"
              type="text"
              className="input mt-1"
              placeholder="e.g. Interview #1 — Participant A"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="label" htmlFor="transcript-content">
              Transcript Content
              <span aria-hidden="true" className="ml-0.5 text-red-500">
                *
              </span>
            </label>
            <textarea
              id="transcript-content"
              className="input mt-1 min-h-[200px] resize-y font-mono text-sm"
              placeholder="Paste the full interview transcript here..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              rows={10}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="btn-secondary text-sm">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary text-sm">
              {submitting ? 'Adding...' : 'Add Transcript'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
