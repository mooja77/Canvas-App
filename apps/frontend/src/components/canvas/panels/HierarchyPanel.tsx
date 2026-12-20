import { useMemo, useState, useCallback, useRef, useEffect } from 'react';
import { useCanvasStore, useCanvasQuestions, useCanvasCodings } from '../../../stores/canvasStore';
import type { CanvasQuestion, CanvasTextCoding } from '@qualcanvas/shared';
import toast from 'react-hot-toast';
import { useEscapeToClose } from '../../../hooks/useEscapeToClose';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

interface HierarchyPanelProps {
  onClose: () => void;
}

interface TreeItem {
  question: CanvasQuestion;
  children: TreeItem[];
  depth: number;
  codingCount: number;
}

export default function HierarchyPanel({ onClose }: HierarchyPanelProps) {
  // Keep Tab inside the dialog and give focus back to the trigger on close.
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
  useEscapeToClose(onClose);
  const questions = useCanvasQuestions();
  const codings = useCanvasCodings();
  const updateQuestion = useCanvasStore((s) => s.updateQuestion);
  const isViewer = useCanvasStore((s) => s.activeCanvas?.myRole === 'viewer');
  const easyMove = import.meta.env.VITE_EASE_QUALCANVAS_07 === 'true';
  const [moveCodeId, setMoveCodeId] = useState<string | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [moveError, setMoveError] = useState('');
  const [savingMove, setSavingMove] = useState(false);
  const savingMoveRef = useRef(false);
  const moveSelect = useRef<HTMLSelectElement>(null);
  const moveTrigger = useRef<HTMLButtonElement | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set(questions.map((q) => q.id)));

  useEffect(() => {
    if (moveCodeId) moveSelect.current?.focus();
    else moveTrigger.current?.focus();
  }, [moveCodeId]);

  const questionsById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const canMoveUnder = useCallback(
    (codeId: string, parentId: string) => {
      const seen = new Set([codeId]);
      let id: string | null = parentId;
      while (id) {
        const code = questionsById.get(id);
        if (!code || seen.has(id)) return false;
        seen.add(id);
        id = code.parentQuestionId ?? null;
      }
      return true;
    },
    [questionsById],
  );

  const moveCode = useCallback(
    async (id: string, parentId: string | null) => {
      if (easyMove && (isViewer || savingMoveRef.current)) return false;
      savingMoveRef.current = true;
      setSavingMove(true);
      try {
        await updateQuestion(id, { parentQuestionId: parentId });
        if (parentId) {
          const ancestors = new Set([parentId]);
          let next = easyMove ? questionsById.get(parentId)?.parentQuestionId : null;
          while (next && !ancestors.has(next)) {
            ancestors.add(next);
            next = questionsById.get(next)?.parentQuestionId;
          }
          setExpandedIds((prev) => new Set([...prev, ...ancestors]));
        }
        toast.success(parentId ? 'Code moved' : 'Moved to top level');
        return true;
      } catch {
        const message = easyMove
          ? 'Could not move this code. Try again.'
          : parentId
            ? 'Failed to move code'
            : 'Failed to move';
        if (easyMove && moveCodeId === id) setMoveError(message);
        else toast.error(message);
        return false;
      } finally {
        savingMoveRef.current = false;
        setSavingMove(false);
      }
    },
    [easyMove, isViewer, moveCodeId, questionsById, updateQuestion],
  );

  // Coding counts per question
  const codingCounts = useMemo(() => {
    const counts = new Map<string, number>();
    codings.forEach((c: CanvasTextCoding) => {
      counts.set(c.questionId, (counts.get(c.questionId) || 0) + 1);
    });
    return counts;
  }, [codings]);

  // Build tree from flat list
  const tree = useMemo(() => {
    const map = new Map<string, TreeItem>();
    const roots: TreeItem[] = [];

    questions.forEach((q: CanvasQuestion) => {
      map.set(q.id, { question: q, children: [], depth: 0, codingCount: codingCounts.get(q.id) || 0 });
    });

    questions.forEach((q: CanvasQuestion) => {
      const item = map.get(q.id)!;
      if (q.parentQuestionId && map.has(q.parentQuestionId)) {
        const parent = map.get(q.parentQuestionId)!;
        parent.children.push(item);
        // Compute depth
        let p = q.parentQuestionId;
        let d = 1;
        while (p && d < 4) {
          const pq = questions.find((x: CanvasQuestion) => x.id === p);
          if (pq?.parentQuestionId) {
            d++;
            p = pq.parentQuestionId;
          } else break;
        }
        item.depth = d;
      } else {
        roots.push(item);
      }
    });

    // Roll up coding counts so a parent family reflects its descendants, not
    // just its own (usually 0) direct codings — mirrors the code sidebar
    // (see codeTree.buildCodeTree). Uses the source own-count map as the base
    // to avoid double-counting mutated values.
    const rollUp = (item: TreeItem): number => {
      let total = codingCounts.get(item.question.id) || 0;
      for (const child of item.children) total += rollUp(child);
      item.codingCount = total;
      return total;
    };
    roots.forEach(rollUp);

    return roots;
  }, [questions, codingCounts]);

  // Flatten tree respecting expanded state
  const flatList = useMemo(() => {
    const result: TreeItem[] = [];
    const walk = (items: TreeItem[]) => {
      items.forEach((item) => {
        result.push(item);
        if (expandedIds.has(item.question.id)) {
          walk(item.children);
        }
      });
    };
    walk(tree);
    return result;
  }, [tree, expandedIds]);

  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleDragStart = useCallback((id: string) => {
    setDragId(id);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, id: string) => {
    e.preventDefault();
    setDragOverId(id);
  }, []);

  const handleDrop = useCallback(
    async (targetId: string) => {
      if (!dragId || dragId === targetId) {
        setDragId(null);
        setDragOverId(null);
        return;
      }

      if (canMoveUnder(dragId, targetId)) await moveCode(dragId, targetId);
      else
        toast.error(
          easyMove ? 'Choose a code outside this group.' : 'Cannot make a parent a child of its own descendant',
        );
      setDragId(null);
      setDragOverId(null);
    },
    [dragId, canMoveUnder, easyMove, moveCode],
  );

  const totalCodingCount = codings.length;

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hierarchy-title"
        className="command-palette-enter w-full max-w-md rounded-2xl bg-white shadow-2xl ring-1 ring-black/10 dark:bg-gray-800 dark:ring-white/10 max-h-[70vh] flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-700 px-4 py-3">
          <div>
            <h3 id="hierarchy-title" className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {easyMove ? 'Group related codes' : 'Code Hierarchy'}
            </h3>
            <p
              className={
                easyMove
                  ? 'mt-1 text-sm text-gray-600 dark:text-gray-300'
                  : 'text-[10px] text-gray-400 dark:text-gray-500 mt-0.5'
              }
            >
              {!easyMove && 'Drag codes to reorganize · '}
              {questions.length} code{questions.length !== 1 ? 's' : ''} &middot; {totalCodingCount} coding
              {totalCodingCount !== 1 ? 's' : ''}
            </p>
            {easyMove && !isViewer && questions.length > 1 && (
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                Choose Move beside a code to put it in a different group.
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className={`rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 transition-colors ${easyMove ? 'grid min-h-11 min-w-11 place-items-center' : ''}`}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {flatList.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-medium text-gray-800 dark:text-gray-100">No codes yet</p>
              <p className="mt-2 px-4 text-xs text-gray-600 dark:text-gray-300">
                Group related codes to see which ideas belong together. Start by highlighting a passage in a transcript
                and naming the idea it carries.
              </p>
              <button
                type="button"
                className="mt-3 min-h-8 rounded-lg bg-brand-600 px-3 py-2 text-xs font-medium text-white hover:bg-brand-700"
                onClick={() => {
                  onClose();
                  window.dispatchEvent(new CustomEvent('qualcanvas:open-transcript-picker'));
                }}
              >
                Paste or import a transcript
              </button>
              <a
                href="/help/first-code.html"
                target="_blank"
                rel="noreferrer"
                className="mt-3 block text-xs text-brand-700 underline dark:text-brand-300"
              >
                See a coded-passage example (89 seconds)
              </a>
            </div>
          ) : (
            <div className="space-y-0.5">
              {flatList.map((item) => {
                const code = item.question;
                const moving = easyMove && !isViewer && code.id === moveCodeId;
                const destinations = moving
                  ? questions.filter(
                      (candidate) => candidate.id !== code.parentQuestionId && canMoveUnder(code.id, candidate.id),
                    )
                  : [];
                const hasChildren = item.children.length > 0;
                const isExpanded = expandedIds.has(item.question.id);
                const isDragOver = dragOverId === item.question.id;
                const isDragging = dragId === item.question.id;

                return (
                  <div key={code.id}>
                    <div
                      draggable={!easyMove || (!isViewer && !savingMove && !moving)}
                      onDragStart={() => handleDragStart(item.question.id)}
                      onDragOver={(e) => handleDragOver(e, item.question.id)}
                      onDragLeave={() => setDragOverId(null)}
                      onDrop={() => handleDrop(item.question.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setDragOverId(null);
                      }}
                      className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-all duration-100 cursor-grab active:cursor-grabbing ${
                        isDragOver
                          ? 'bg-brand-50 dark:bg-brand-900/30 ring-1 ring-brand-300 dark:ring-brand-700'
                          : isDragging
                            ? 'opacity-40'
                            : 'hover:bg-gray-50 dark:hover:bg-gray-750'
                      }`}
                      style={{ paddingLeft: `${8 + item.depth * 20}px` }}
                    >
                      {/* Expand/collapse */}
                      {hasChildren ? (
                        <button
                          onClick={() => toggleExpanded(item.question.id)}
                          aria-label={easyMove ? `${isExpanded ? 'Hide' : 'Show'} codes under ${code.text}` : undefined}
                          aria-expanded={easyMove ? isExpanded : undefined}
                          className={`shrink-0 rounded p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 ${easyMove ? 'grid min-h-11 min-w-11 place-items-center' : ''}`}
                        >
                          <svg
                            className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={2}
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                          </svg>
                        </button>
                      ) : (
                        <span className="w-4" />
                      )}

                      {/* Color dot */}
                      <div
                        className="h-3 w-3 rounded-full shrink-0 ring-1 ring-black/10"
                        style={{ backgroundColor: item.question.color }}
                      />

                      {/* Label */}
                      <span className="text-xs text-gray-800 dark:text-gray-200 flex-1 truncate">
                        {item.question.text}
                      </span>

                      {/* Coding count */}
                      <span className="shrink-0 text-[10px] tabular-nums text-gray-400">{item.codingCount}</span>

                      {/* Move to root */}
                      {!easyMove && item.depth > 0 && (
                        <button
                          onClick={() => void moveCode(item.question.id, null)}
                          className="shrink-0 rounded p-0.5 text-gray-300 hover:text-gray-600 dark:hover:text-gray-400 transition-colors"
                          title="Move to top level"
                        >
                          <svg
                            className="h-3 w-3"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={2}
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                          </svg>
                        </button>
                      )}
                      {easyMove && !isViewer && questions.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Move ${code.text}`}
                          aria-expanded={moving}
                          disabled={savingMove}
                          className="min-h-11 min-w-11 shrink-0 rounded-md px-2 text-sm font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-200 dark:hover:bg-brand-900/30"
                          onClick={(event) => {
                            moveTrigger.current = event.currentTarget;
                            setMoveCodeId(moving ? null : code.id);
                            setDestination(null);
                            setMoveError('');
                          }}
                        >
                          Move
                        </button>
                      )}
                    </div>
                    {moving && (
                      <form
                        className="mx-2 mb-2 space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700"
                        onSubmit={async (event) => {
                          event.preventDefault();
                          const parent = destination ? destinations.find(({ id }) => id === destination) : undefined;
                          if (!parent && (destination !== '' || !code.parentQuestionId)) return;
                          if (await moveCode(code.id, parent?.id ?? null)) setMoveCodeId(null);
                        }}
                      >
                        <label className="block break-words text-sm font-medium text-gray-900 dark:text-gray-100">
                          Move {code.text} under
                          <select
                            ref={moveSelect}
                            value={destination ?? 'choose'}
                            disabled={savingMove}
                            onChange={(event) => {
                              setDestination(event.target.value);
                              setMoveError('');
                            }}
                            className="mt-1 block min-h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-base text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
                          >
                            <option value="choose" disabled>
                              Choose where to move it
                            </option>
                            {code.parentQuestionId && <option value="">Top level</option>}
                            {destinations.map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.text}
                              </option>
                            ))}
                          </select>
                        </label>
                        {moveError && (
                          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                            {moveError}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={savingMove || destination === null}
                            className="btn-primary min-h-11 px-3 text-sm disabled:opacity-50"
                          >
                            {savingMove ? 'Moving…' : 'Move code'}
                          </button>
                          <button
                            type="button"
                            disabled={savingMove}
                            className="min-h-11 px-2 text-sm text-gray-700 dark:text-gray-200"
                            onClick={() => setMoveCodeId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Drop zone for root level */}
        {dragId && (
          <div
            className="mx-2 mb-2 rounded-lg border-2 border-dashed border-gray-200 dark:border-gray-700 py-2 text-center text-[10px] text-gray-400 transition-colors hover:border-brand-300 hover:text-brand-500"
            onDragOver={(e) => {
              e.preventDefault();
            }}
            onDrop={() => {
              void moveCode(dragId, null);
              setDragId(null);
              setDragOverId(null);
            }}
          >
            Drop here to move to top level
          </div>
        )}
      </div>
    </div>
  );
}
