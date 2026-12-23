import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { importQdpx, indexCanvas } = vi.hoisted(() => ({ importQdpx: vi.fn(), indexCanvas: vi.fn() }));
vi.mock('../../../services/api', () => ({
  canvasApi: { importQdpx },
  canvasClient: { get: vi.fn().mockResolvedValue({ data: { success: true, data: [] } }) },
}));
vi.mock('../../../stores/canvasStore', () => ({
  useActiveCanvas: () => ({ id: 'fixture', name: 'Sample study', transcripts: [] }),
}));
vi.mock('../../../stores/chatStore', () => {
  const noop = () => {};
  return {
    useChatStore: () => ({
      messages: [],
      loadHistory: noop,
      clearMessages: noop,
      indexCanvas,
    }),
  };
});

const loadPanels = async (flag?: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_EASE_QUALCANVAS_STUDY_TOOLS', flag);
  const [survey, project, ethics, assistant] = await Promise.all([
    import('./SurveyImportModal'),
    import('./QdpxImportModal'),
    import('./EthicsCompliancePanel'),
    import('./ResearchAssistantPanel'),
  ]);
  return { Survey: survey.default, Project: project.default, Ethics: ethics.default, Assistant: assistant.default };
};

beforeEach(() => {
  importQdpx.mockReset();
  indexCanvas.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('study tools ease switch', () => {
  it('uses the existing labels when the switch is unset', async () => {
    const { Survey, Project, Ethics, Assistant } = await loadPanels();
    const close = vi.fn();
    render(<Survey isOpen onClose={close} onImport={vi.fn()} />);
    render(<Project canvasId="fixture" onClose={close} onImported={vi.fn()} />);
    render(<Ethics onClose={close} />);
    render(<Assistant onClose={close} />);
    expect(screen.getByText('Import Survey Data (CSV)')).toBeVisible();
    expect(screen.getByText('Import QDPX File')).toBeVisible();
    expect(screen.getByText('Ethics & Compliance')).toBeVisible();
    expect(screen.getByText('Index Canvas Data')).toBeVisible();
    await waitFor(() => expect(screen.queryByLabelText('Loading ethics settings')).toBeNull());
  });

  it('maps a CSV and imports only the rows with answers', async () => {
    const { Survey } = await loadPanels('true');
    const onImport = vi.fn();
    const close = vi.fn();
    render(<Survey isOpen onClose={close} onImport={onImport} />);
    const csv = new File(['name,response\nP1,First answer\nP2,'], 'survey.csv');
    fireEvent.change(screen.getByLabelText('Choose a CSV file'), { target: { files: [csv] } });
    expect(await screen.findByLabelText('Written answer')).toHaveValue('response');
    expect(screen.getByLabelText('Response name or ID')).toHaveValue('name');
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 response' }));
    expect(onImport).toHaveBeenCalledWith([{ title: 'P1', content: 'First answer' }], expect.any(Function));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });

  it('offers a keyboard-reachable project picker and keeps the file after an import error', async () => {
    const { Project } = await loadPanels('true');
    importQdpx.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: {} });
    const onImported = vi.fn();
    const { baseElement } = render(<Project canvasId="fixture" onClose={vi.fn()} onImported={onImported} />);
    const input = baseElement.querySelector('input[type=file]') as HTMLInputElement;
    const open = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Choose a .qdpx or .zip file' }));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { files: [new File(['fixture'], 'study.qdpx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import project' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The project did not import');
    expect(screen.getByRole('status')).toHaveTextContent('study.qdpx');
    fireEvent.click(screen.getByRole('button', { name: 'Import project' }));
    await waitFor(() => expect(onImported).toHaveBeenCalledOnce());
    expect(importQdpx).toHaveBeenCalledTimes(2);
  });

  it('guides users to transcript redaction and exposes the selected tab', async () => {
    const { Ethics } = await loadPanels('true');
    render(<Ethics onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByLabelText('Loading ethics settings')).toBeNull());
    const tab = screen.getByRole('button', { name: 'Remove names' });
    fireEvent.click(tab);
    expect(tab).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/check the preview before saving/)).toBeVisible();
  });

  it('explains which study material the assistant uses and prepares only on request', async () => {
    const { Assistant } = await loadPanels('true');
    render(<Assistant onClose={vi.fn()} />);
    expect(screen.getByText(/transcripts, coded passages and notes in this canvas/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Question about this study' })).toBeVisible();
    expect(indexCanvas).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Prepare this study' }));
    expect(indexCanvas).toHaveBeenCalledWith('fixture');
  });
});
