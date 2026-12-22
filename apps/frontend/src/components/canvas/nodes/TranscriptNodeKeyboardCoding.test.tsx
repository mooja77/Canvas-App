import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TranscriptNode from './TranscriptNode';

const { mockSetPendingSelection, viewer } = vi.hoisted(() => ({
  mockSetPendingSelection: vi.fn(),
  viewer: { enabled: false },
}));

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Right: 'right', Left: 'left' },
  NodeResizer: () => null,
}));

vi.mock('./useNodeCollapsed', () => ({
  useNodeCollapsed: () => ({ collapsed: false, toggleCollapsed: vi.fn() }),
}));

vi.mock('../panels/QuickCodePopover', () => ({
  default: ({ codedText, startOffset, endOffset }: { codedText: string; startOffset: number; endOffset: number }) => (
    <div data-testid="quick-code-popover">
      {codedText}:{startOffset}-{endOffset}
    </div>
  ),
}));

vi.mock('../../../stores/canvasStore', () => {
  const transcript = {
    id: 'tr-1',
    title: 'Participant 1',
    content: 'The onboarding felt quick and clear for new nurses.',
    caseId: null,
  };
  const state = {
    activeCanvas: {
      get myRole() {
        return viewer.enabled ? 'viewer' : 'owner';
      },
      codings: [],
      transcripts: [transcript],
      questions: [],
      cases: [],
    },
    pendingSelection: null as null | {
      transcriptId: string;
      startOffset: number;
      endOffset: number;
      codedText: string;
    },
    setPendingSelection: (
      sel: { transcriptId: string; startOffset: number; endOffset: number; codedText: string } | null,
    ) => {
      state.pendingSelection = sel;
      mockSetPendingSelection(sel);
    },
    deleteTranscript: vi.fn(),
    codeInVivo: vi.fn(),
    spreadToParagraph: vi.fn(),
  };
  const useCanvasStore = (selector: (s: typeof state) => unknown) => selector(state);
  return {
    useCanvasStore,
    useCanvasQuestions: () => [],
    useCanvasTranscripts: () => [transcript],
    useCanvasCases: () => [],
    usePendingSelection: () => state.pendingSelection,
    useShowCodingStripes: () => false,
  };
});

vi.mock('../../../stores/uiStore', () => ({
  useUIStore: (selector: (s: { zoomTier: string; verifyHighlight: null }) => unknown) =>
    selector({ zoomTier: 'full', verifyHighlight: null }),
}));

function renderTranscript() {
  render(
    <MemoryRouter>
      <TranscriptNode
        id="transcript-tr-1"
        type="transcript"
        selected={false}
        dragging={false}
        draggable={true}
        selectable={true}
        deletable={true}
        zIndex={1}
        isConnectable={true}
        positionAbsoluteX={0}
        positionAbsoluteY={0}
        data={{ transcriptId: 'tr-1', title: 'Participant 1' }}
      />
    </MemoryRouter>,
  );
}

describe('TranscriptNode keyboard coding (qualcanvas-9)', () => {
  const dialogPrototype = HTMLDialogElement.prototype;
  const originalShowModal = Object.getOwnPropertyDescriptor(dialogPrototype, 'showModal');

  beforeAll(() => {
    if (!originalShowModal) {
      Object.defineProperty(dialogPrototype, 'showModal', {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      });
    }
  });
  afterAll(() => {
    if (!originalShowModal) Reflect.deleteProperty(dialogPrototype, 'showModal');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    viewer.enabled = false;
    vi.stubEnv('VITE_EASE_QUALCANVAS_01', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('lets a keyboard-only user select a passage in the textarea and open QuickCodePopover without a mouse', () => {
    renderTranscript();
    expect(screen.queryByRole('button', { name: 'Code by paragraph' })).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Code with keyboard' });
    fireEvent.click(toggle);

    const textarea = screen.getByLabelText('Select transcript passage with keyboard') as HTMLTextAreaElement;
    // Select " onboarding felt quick " (with surrounding spaces to verify offset trimming)
    textarea.selectionStart = 3;
    textarea.selectionEnd = 26;
    fireEvent.select(textarea);

    fireEvent.click(screen.getByRole('button', { name: 'Code selection' }));

    expect(mockSetPendingSelection).toHaveBeenCalledWith({
      transcriptId: 'tr-1',
      startOffset: 4,
      endOffset: 25,
      codedText: 'onboarding felt quick',
    });
  });

  it('opens the existing code chooser with the exact selected paragraph', () => {
    vi.stubEnv('VITE_EASE_QUALCANVAS_01', 'true');
    renderTranscript();
    fireEvent.click(screen.getByRole('button', { name: 'Code by paragraph' }));
    fireEvent.click(screen.getByRole('button', { name: 'Code this paragraph (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose a code' }));
    expect(screen.getByTestId('quick-code-popover')).toHaveTextContent(
      'The onboarding felt quick and clear for new nurses.',
    );
    expect(mockSetPendingSelection).toHaveBeenLastCalledWith({
      transcriptId: 'tr-1',
      startOffset: 0,
      endOffset: 51,
      codedText: 'The onboarding felt quick and clear for new nurses.',
    });
  });

  it('does not offer paragraph coding to viewers', () => {
    viewer.enabled = true;
    vi.stubEnv('VITE_EASE_QUALCANVAS_01', 'true');
    renderTranscript();
    expect(screen.queryByRole('button', { name: 'Code by paragraph' })).not.toBeInTheDocument();
  });
});
