import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const { mockPrisma, mockGenerateExcelExport } = vi.hoisted(() => ({
  mockPrisma: {
    codingCanvas: { findUnique: vi.fn() },
  },
  mockGenerateExcelExport: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../utils/routeHelpers.js', () => ({
  getAuthId: vi.fn(() => 'da-1'),
  getAuthUserId: vi.fn(() => 'user-1'),
  getOwnedCanvas: vi.fn().mockResolvedValue(undefined),
  safeJsonParse: vi.fn((v: unknown) => v),
}));
vi.mock('../middleware/planLimits.js', () => ({
  checkExportFormat: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('../utils/excelExport.js', () => ({
  generateExcelExport: mockGenerateExcelExport,
}));
vi.mock('../lib/onboardingObservations.js', () => ({
  observeSetupStep: vi.fn().mockResolvedValue(undefined),
}));

import { exportRoutes } from './exportRoutes.js';
import { errorHandler } from '../middleware/errorHandler.js';

function createApp() {
  const app = express();
  app.use('/api', exportRoutes);
  app.use(errorHandler);
  return app;
}

describe('GET /api/canvas/:id/export/excel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGenerateExcelExport.mockResolvedValue(Buffer.from('xlsx-bytes'));
  });

  it('excludes deleted transcripts and codings belonging to deleted transcripts', async () => {
    const canvasId = 'c123456789012345678901234';
    mockPrisma.codingCanvas.findUnique.mockResolvedValue({
      id: canvasId,
      name: 'Study Café €',
      questions: [{ id: 'q1', text: 'Theme' }],
      transcripts: [{ id: 't-active', title: 'Active', content: 'Hello', deletedAt: null }],
      codings: [
        { id: 'c1', transcriptId: 't-active', questionId: 'q1', codedText: 'Hello' },
        { id: 'c2', transcriptId: 't-deleted', questionId: 'q1', codedText: 'Deleted' },
      ],
      cases: [],
    });

    const res = await request(createApp()).get(`/api/canvas/${canvasId}/export/excel`);

    expect(res.status).toBe(200);
    expect(mockPrisma.codingCanvas.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: canvasId },
        include: expect.objectContaining({
          transcripts: { where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } },
        }),
      }),
    );
    expect(mockGenerateExcelExport).toHaveBeenCalledWith(
      expect.objectContaining({
        transcripts: [expect.objectContaining({ id: 't-active' })],
        codings: [expect.objectContaining({ id: 'c1', transcriptId: 't-active' })],
      }),
    );
  });
});
