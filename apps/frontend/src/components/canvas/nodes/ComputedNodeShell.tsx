import { memo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Handle, Position, NodeResizer } from '@xyflow/react';
import { useCanvasStore, useRunningNodeId } from '../../../stores/canvasStore';
import { apiErrorMessage } from '../../../services/api';
import ConfirmDialog from '../ConfirmDialog';
import { useNodeCollapsed } from './useNodeCollapsed';

interface ComputedNodeShellProps {
  nodeId: string;
  computedNodeId: string;
  label: string;
  icon: ReactNode;
  color: string;
  children: ReactNode;
  selected?: boolean;
  collapsed?: boolean;
  zoomLevel?: number;
  onConfigure?: () => void;
  /**
   * Why this node cannot be run yet, or null when it can. The Run button had
   * no disabled condition at all, so an unconfigured Search node invited a
   * click that the server had to refuse - and before the server refused it,
   * that click persisted a multi-megabyte junk result on the canvas.
   */
  runDisabledReason?: string | null;
}

function ComputedNodeShell({
  nodeId,
  computedNodeId,
  label,
  icon,
  color,
  children,
  selected,
  collapsed: collapsedProp,
  zoomLevel: zoomLevelProp,
  onConfigure,
  runDisabledReason = null,
}: ComputedNodeShellProps) {
  const runComputedNode = useCanvasStore((s) => s.runComputedNode);
  const deleteComputedNode = useCanvasStore((s) => s.deleteComputedNode);
  const runningNodeId = useRunningNodeId();
  const [running, setRunning] = useState(false);
  const isRunningGlobal = runningNodeId === computedNodeId;
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const { collapsed, toggleCollapsed } = useNodeCollapsed(nodeId, collapsedProp);

  const isZoomedOut = (zoomLevelProp ?? 100) < 30;

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    setWarning(null);
    try {
      const updated = await runComputedNode(computedNodeId);
      const truncated = (updated as { result?: { _truncated?: { totalCodings: number; usedCodings: number } } })?.result
        ?._truncated;
      if (truncated) {
        setWarning(
          `Result uses ${truncated.usedCodings.toLocaleString()} of ${truncated.totalCodings.toLocaleString()} codings. Narrow the analysis to avoid sampling.`,
        );
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      setError(apiErrorMessage(err, "We couldn't run this analysis right now. Try again in a moment."));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className={`group relative min-w-[280px] w-full h-full rounded-xl bg-white/95 dark:bg-gray-800/95 backdrop-blur-sm shadow-node transition-all duration-200 hover:shadow-node-hover hover:-translate-y-px ${
        selected || running || isRunningGlobal ? 'ring-2' : 'ring-1 ring-gray-200/70 dark:ring-gray-700/60'
      } ${running || isRunningGlobal ? 'animate-pulse' : ''}`}
      style={{
        ...(selected || running || isRunningGlobal
          ? ({ '--tw-ring-color': running || isRunningGlobal ? `${color}99` : color } as React.CSSProperties)
          : {}),
        ...(running || isRunningGlobal ? { boxShadow: `0 0 16px ${color}40` } : {}),
      }}
    >
      {/* Color identity spine — a calm left-edge accent matching the Code node,
          so every analysis type reads its identity at a glance (inset + rounded
          so it sits cleanly inside the card corners without overflow clipping). */}
      <div
        className="pointer-events-none absolute inset-y-2 left-0 z-30 w-1 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />

      <NodeResizer
        minWidth={280}
        minHeight={collapsed ? 44 : 100}
        lineClassName="!border-indigo-400/50"
        handleClassName="!w-2 !h-2 !bg-indigo-400 !border-indigo-500"
        isVisible={selected}
      />

      <Handle
        type="target"
        position={Position.Left}
        id={`computed-target-${nodeId}`}
        className="!h-4 !w-4 !border-2 transition-all duration-200"
        style={{ borderColor: color, backgroundColor: color, top: '50%' }}
      />

      {/* Header — calm and transparent over the card surface; the tinted icon +
          color spine carry identity. Run stays present (it's the node's whole
          purpose); secondary controls reveal on hover so the result is the hero. */}
      <div className="drag-handle relative z-20 flex items-center justify-between gap-2 pl-4 pr-1.5 py-2 cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0" style={{ color }}>
            {icon}
          </span>
          <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 truncate">{label}</span>
        </div>
        <div className="flex items-center gap-0.5">
          {running || isRunningGlobal ? (
            <span className="flex items-center gap-1 px-1 text-[10px] font-medium text-green-600 dark:text-green-400">
              <svg className="h-3 w-3 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Running...
            </span>
          ) : (
            <button
              onClick={handleRun}
              disabled={!!runDisabledReason}
              className="rounded p-1 text-gray-400 hover:text-green-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-gray-400 dark:text-gray-500 dark:hover:text-green-400 dark:disabled:hover:text-gray-500"
              title={runDisabledReason ?? 'Run computation'}
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z"
                />
              </svg>
            </button>
          )}
          <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
            <button
              onClick={toggleCollapsed}
              className="rounded p-1 text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
              title={collapsed ? 'Expand' : 'Collapse'}
            >
              <svg
                className={`h-3.5 w-3.5 transition-transform ${collapsed ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 15.75 7.5-7.5 7.5 7.5" />
              </svg>
            </button>
            {onConfigure && (
              <button
                onClick={onConfigure}
                className="rounded p-1 text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
                title="Configure"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z"
                  />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                </svg>
              </button>
            )}
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="rounded p-1 text-gray-400 hover:text-red-600 dark:text-gray-500 dark:hover:text-red-400"
              title="Delete node"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Body - collapsible (transparent so the card reads as one elevated surface) */}
      {!collapsed && !isZoomedOut && (
        <div className="relative z-10 rounded-b-xl nodrag nowheel overflow-hidden">
          {error && (
            <div className="px-3 py-1.5 text-xs text-red-600 bg-red-50 dark:bg-red-900/20 dark:text-red-400">
              {error}
            </div>
          )}
          {warning && (
            <div className="bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
              {warning}
            </div>
          )}
          {(running || isRunningGlobal) && (
            <div
              className="skeleton absolute inset-0 z-10 pointer-events-none"
              style={{ opacity: 0.35, borderRadius: 0 }}
            />
          )}
          {children}
        </div>
      )}

      {/* Delete confirmation */}
      {showDeleteConfirm &&
        createPortal(
          <ConfirmDialog
            title={`Delete ${label}`}
            message={`Delete the "${label}" analysis node? This cannot be undone.`}
            onConfirm={async () => {
              await deleteComputedNode(computedNodeId);
              setShowDeleteConfirm(false);
            }}
            onCancel={() => setShowDeleteConfirm(false)}
          />,
          document.body,
        )}
    </div>
  );
}

export default memo(ComputedNodeShell);
