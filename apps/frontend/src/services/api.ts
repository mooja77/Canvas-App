import axios from 'axios';
import { useAuthStore } from '../stores/authStore';
import type {
  CreateCanvasInput,
  CreateTranscriptInput,
  UpdateTranscriptInput,
  CreateQuestionInput,
  UpdateQuestionInput,
  CreateMemoInput,
  UpdateMemoInput,
  CreateCodingInput,
  UpdateCodingInput,
  SaveLayoutInput,
  CreateCaseInput,
  UpdateCaseInput,
  CreateRelationInput,
  CreateComputedNodeInput,
  UpdateComputedNodeInput,
  AutoCodeInput,
  SuggestCodesInput,
  AutoCodeTranscriptInput,
  CanvasDetail,
  CodingCanvas,
} from '@qualcanvas/shared';

// ─── Canvas API client (points to QualCanvas backend) ───

const API_BASE = import.meta.env.VITE_API_URL || '/api';

// withCredentials: true so the httpOnly jwt cookie (set by login endpoints)
// rides along on every request. The API is served from api.qualcanvas.com — a
// subdomain that shares the registrable domain (qualcanvas.com) with the
// frontend — so the cookie is FIRST-PARTY and every browser (incl. Safari, which
// blocks third-party cookies by default) accepts and sends it. See VITE_API_URL.
export const canvasClient = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

const WRITE_METHODS = new Set(['post', 'put', 'patch', 'delete']);

// Fail write requests fast with a clear honest message when the browser is
// offline instead of sending doomed requests that time out or surface raw
// Axios errors. Offline edits are not queued.
canvasClient.interceptors.request.use((config) => {
  const method = (config.method || 'get').toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false && WRITE_METHODS.has(method)) {
    const err = new axios.AxiosError(
      'You are offline. Changes are not saved until you reconnect.',
      'ERR_NETWORK',
      config,
      undefined,
      {
        status: 0,
        statusText: 'Offline',
        headers: {},
        config,
        data: { error: 'You are offline. Changes are not saved until you reconnect.' },
      },
    );
    return Promise.reject(err);
  }
  return config;
});

// Auth is now carried by the httpOnly jwt cookie (set by login endpoints and
// automatically sent with every request thanks to withCredentials above).
// The previous localStorage-based Bearer header injection was removed as part
// of the C3 phase 2 cookie-only migration.

// Plan limit interceptor — fires custom event on PLAN_LIMIT_EXCEEDED
canvasClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 403 && error.response?.data?.code === 'PLAN_LIMIT_EXCEEDED') {
      const detail = error.response.data;
      window.dispatchEvent(new CustomEvent('plan-limit-exceeded', { detail }));
    }
    // An AI feature was used without the researcher's own AI key: open the
    // "Connect your AI account" wizard (components/ai/ConnectAiWizard.tsx).
    if (error.response?.data?.code === 'AI_KEY_REQUIRED') {
      window.dispatchEvent(new CustomEvent('ai-key-required', { detail: error.response.data }));
    }
    return Promise.reject(error);
  },
);

// Plan sync interceptor — reads X-User-Plan header from server.
//
// The header carries the EFFECTIVE plan: the backend stamps it AFTER applying
// the free-trial overlay (middleware/auth.ts sends 'pro' for a verified Free
// user inside their trial window). Writing it into `plan` therefore conflated
// "actually subscribed to Pro" with "Free user on a trial", and every consumer
// of `plan` inherited the lie — most visibly the trial banner. `effectivePlan`
// is the field that exists for the overlay and the one feature gating reads,
// so sync that and leave `plan` to mean what the account actually pays for.
// (`plan` itself is refreshed from /auth/me — see CanvasPage.)
canvasClient.interceptors.response.use(
  (response) => {
    const serverPlan = response.headers['x-user-plan'];
    if (serverPlan) {
      const { effectivePlan, setEffectivePlan } = useAuthStore.getState();
      if (effectivePlan !== serverPlan) {
        setEffectivePlan(serverPlan);
      }
    }
    return response;
  },
  (error) => Promise.reject(error),
);

let isRedirecting = false;

// A 401 from a login/signup attempt means "bad credentials", not "your session
// ended" — let the caller's catch block toast a relevant message. Without this
// guard a user with stale localStorage who fails fresh login gets redirected
// to /login?expired=true, which is confusing and looks like a bug.
const AUTH_ATTEMPT_URL =
  /\/auth(\/(email-login|google|signup|register|access-code|link-account|verify-email|reset-password|forgot-password|logout|resend-verification))?$/;

// 401 interceptor — expired JWT redirect
canvasClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const url: string = error.config?.url || '';
    const isAuthAttempt = AUTH_ATTEMPT_URL.test(url);
    if (error.response?.status === 401 && error.response?.data?.code !== 'PLAN_LIMIT_EXCEEDED' && !isAuthAttempt) {
      if (!isRedirecting && useAuthStore.getState().authenticated) {
        isRedirecting = true;
        // Session expiry is involuntary - the 24h JWT has no refresh endpoint,
        // so every user reaches this eventually. Keep their locally-stored
        // research data (journals, weights, sticky notes, offline queue); a
        // different account signing in is what clears it.
        useAuthStore.getState().logout({ preserveLocalData: true });
        window.location.href = '/login?expired=true';
        setTimeout(() => {
          isRedirecting = false;
        }, 2000);
      }
    }
    return Promise.reject(error);
  },
);

/**
 * The server's error messages are written for end users ("You have view-only
 * access…", "Your plan allows…") — prefer them over a generic fallback so a
 * failed action explains itself, and translate raw Axios/network failures into
 * plain language so users never see "Request failed with status code 500".
 */
export const apiErrorMessage = (err: unknown, fallback: string): string => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const axiosErr = err as any;
  const serverMsg = axiosErr?.response?.data?.error;
  if (typeof serverMsg === 'string' && serverMsg.trim() && !/^Request failed with status code \d+/i.test(serverMsg)) {
    return serverMsg;
  }
  const status: number | undefined = axiosErr?.response?.status;
  if (
    !axiosErr?.response &&
    ((typeof navigator !== 'undefined' && navigator.onLine === false) ||
      axiosErr?.code === 'ERR_NETWORK' ||
      axiosErr?.message === 'Network Error')
  ) {
    return 'No internet connection. Your change was not saved. Check your connection and try again.';
  }
  if (axiosErr?.code === 'ECONNABORTED') {
    return 'That request timed out. Please try again.';
  }
  if (status === 429) {
    return 'Too many requests right now. Wait a moment and try again.';
  }
  if (status === 413) {
    return 'That file or text is too large to upload. Try a smaller file.';
  }
  if (typeof status === 'number' && status >= 500) {
    return 'Something went wrong on our side. Please try again in a moment.';
  }
  return fallback;
};

const DETAIL_COLLECTIONS = [
  'transcripts',
  'questions',
  'memos',
  'codings',
  'nodePositions',
  'cases',
  'relations',
  'computedNodes',
] as const;

/**
 * Both pagers below use offsets, so a row deleted (or, for the canvas list
 * ordered by updatedAt, touched) between two requests shifts a row already
 * received into the next page (bug hunt 2026-09-02 M1/M2). Keep the first
 * copy of each id; rows without an id are kept as they are.
 */
function dedupeById<T>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const id = (row as { id?: unknown } | null)?.id;
    if (typeof id !== 'string') return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function getCompleteCanvas(canvasId: string) {
  const first = await canvasClient.get(`/canvas/${canvasId}`, { params: { detailPage: 0, detailPageSize: 500 } });
  const merged = first.data.data as CanvasDetail;
  let hasMore = first.data.detailPagination?.hasMore as Record<string, boolean> | undefined;
  let detailPage = 1;

  // Each API response is bounded. Aggregate the pages before publishing the
  // canvas to the store so users never see a misleading half-loaded graph.
  while (hasMore && Object.values(hasMore).some(Boolean)) {
    if (detailPage > 10_000) throw new Error('Canvas detail pagination did not terminate');
    const response = await canvasClient.get(`/canvas/${canvasId}`, {
      params: { detailPage, detailPageSize: 500 },
    });
    const page = response.data.data as CanvasDetail;
    for (const key of DETAIL_COLLECTIONS) {
      (merged[key] as unknown[]) = [...(merged[key] as unknown[]), ...(page[key] as unknown[])];
    }
    hasMore = response.data.detailPagination?.hasMore;
    detailPage++;
  }
  for (const key of DETAIL_COLLECTIONS) {
    (merged[key] as unknown[]) = dedupeById(merged[key] as unknown[]);
  }

  first.data.data = merged;
  return first;
}

export async function getAllCanvases(): Promise<
  (CodingCanvas & { _count?: { transcripts: number; questions: number; codings: number }; sharedWithMe?: boolean })[]
> {
  const result: (CodingCanvas & {
    _count?: { transcripts: number; questions: number; codings: number };
    sharedWithMe?: boolean;
  })[] = [];
  const limit = 200;
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  while (offset < total) {
    const response = await canvasClient.get('/canvas', { params: { limit, offset } });
    const page = response.data.data || [];
    result.push(...page);
    total = Number.isFinite(response.data.total) ? response.data.total : result.length;
    if (page.length === 0) break;
    offset += page.length;
  }
  return dedupeById(result);
}

// A layout PUT that never answers (proxy stall, dropped connection with no
// RST) otherwise sits in the per-canvas save queue forever and the status
// chip stays on "Saving" (bug hunt 2026-09-02 M3). The route is a handful of
// upserts; 15 s is far beyond its normal latency.
const LAYOUT_SAVE_TIMEOUT_MS = 15_000;

export const canvasApi = {
  // ─── Canvas CRUD ───
  getCanvases: (limit = 200, offset = 0) => canvasClient.get('/canvas', { params: { limit, offset } }),

  createCanvas: (data: CreateCanvasInput) => canvasClient.post('/canvas', data),

  getCanvas: getCompleteCanvas,

  updateCanvas: (canvasId: string, data: Partial<CreateCanvasInput> & { researchParadigm?: string | null }) =>
    canvasClient.put(`/canvas/${canvasId}`, data),

  deleteCanvas: (canvasId: string) => canvasClient.delete(`/canvas/${canvasId}`),

  // ─── Trash (soft delete) ───
  getTrash: () => canvasClient.get('/canvas/trash'),

  restoreCanvas: (canvasId: string) => canvasClient.post(`/canvas/${canvasId}/restore`),

  permanentDeleteCanvas: (canvasId: string) => canvasClient.delete(`/canvas/${canvasId}/permanent`),

  // Removes the starter template's seeded study; the codebook and the
  // researcher's own material stay.
  removeSampleData: (canvasId: string) =>
    canvasClient.delete<{
      success: boolean;
      data: { removed: { transcripts: number; codings: number; memos: number } };
    }>(`/canvas/${canvasId}/sample-data`),

  // ─── Transcripts ───
  addTranscript: (canvasId: string, data: CreateTranscriptInput) =>
    canvasClient.post(`/canvas/${canvasId}/transcripts`, data),

  updateTranscript: (canvasId: string, tid: string, data: UpdateTranscriptInput) =>
    canvasClient.put(`/canvas/${canvasId}/transcripts/${tid}`, data),

  deleteTranscript: (canvasId: string, tid: string) => canvasClient.delete(`/canvas/${canvasId}/transcripts/${tid}`),

  // ─── Questions ───
  addQuestion: (canvasId: string, data: CreateQuestionInput) =>
    canvasClient.post(`/canvas/${canvasId}/questions`, data),

  updateQuestion: (canvasId: string, qid: string, data: UpdateQuestionInput) =>
    canvasClient.put(`/canvas/${canvasId}/questions/${qid}`, data),

  deleteQuestion: (canvasId: string, qid: string) => canvasClient.delete(`/canvas/${canvasId}/questions/${qid}`),

  // ─── Memos ───
  addMemo: (canvasId: string, data: CreateMemoInput) => canvasClient.post(`/canvas/${canvasId}/memos`, data),

  updateMemo: (canvasId: string, mid: string, data: UpdateMemoInput) =>
    canvasClient.put(`/canvas/${canvasId}/memos/${mid}`, data),

  deleteMemo: (canvasId: string, mid: string) => canvasClient.delete(`/canvas/${canvasId}/memos/${mid}`),

  // ─── Codings ───
  createCoding: (canvasId: string, data: CreateCodingInput) => canvasClient.post(`/canvas/${canvasId}/codings`, data),

  deleteCoding: (canvasId: string, codingId: string) => canvasClient.delete(`/canvas/${canvasId}/codings/${codingId}`),

  reassignCoding: (canvasId: string, codingId: string, newQuestionId: string) =>
    canvasClient.put(`/canvas/${canvasId}/codings/${codingId}/reassign`, { newQuestionId }),

  updateCoding: (canvasId: string, codingId: string, data: UpdateCodingInput) =>
    canvasClient.put(`/canvas/${canvasId}/codings/${codingId}`, data),

  // ─── Layout ───
  saveLayout: (canvasId: string, data: SaveLayoutInput) =>
    canvasClient.put(`/canvas/${canvasId}/layout`, data, { timeout: LAYOUT_SAVE_TIMEOUT_MS }),

  getArtifact: (canvasId: string, type: 'sticky-notes' | 'theme-groups' | 'code-weights') =>
    canvasClient.get(`/canvas/${canvasId}/artifacts/${type}`),

  saveArtifact: <T>(canvasId: string, type: 'sticky-notes' | 'theme-groups' | 'code-weights', value: T) =>
    canvasClient.put(`/canvas/${canvasId}/artifacts/${type}`, { value }),

  // ─── Cases ───
  createCase: (canvasId: string, data: CreateCaseInput) => canvasClient.post(`/canvas/${canvasId}/cases`, data),

  updateCase: (canvasId: string, caseId: string, data: UpdateCaseInput) =>
    canvasClient.put(`/canvas/${canvasId}/cases/${caseId}`, data),

  deleteCase: (canvasId: string, caseId: string) => canvasClient.delete(`/canvas/${canvasId}/cases/${caseId}`),

  // ─── Relations ───
  createRelation: (canvasId: string, data: CreateRelationInput) =>
    canvasClient.post(`/canvas/${canvasId}/relations`, data),

  updateRelation: (canvasId: string, relId: string, data: { label: string }) =>
    canvasClient.put(`/canvas/${canvasId}/relations/${relId}`, data),

  deleteRelation: (canvasId: string, relId: string) => canvasClient.delete(`/canvas/${canvasId}/relations/${relId}`),

  // ─── Computed Nodes ───
  createComputedNode: (canvasId: string, data: CreateComputedNodeInput) =>
    canvasClient.post(`/canvas/${canvasId}/computed`, data),

  updateComputedNode: (canvasId: string, nodeId: string, data: UpdateComputedNodeInput) =>
    canvasClient.put(`/canvas/${canvasId}/computed/${nodeId}`, data),

  deleteComputedNode: (canvasId: string, nodeId: string) =>
    canvasClient.delete(`/canvas/${canvasId}/computed/${nodeId}`),

  runComputedNode: (canvasId: string, nodeId: string) =>
    canvasClient.post(`/canvas/${canvasId}/computed/${nodeId}/run`),

  // ─── Auto-Code ───
  autoCode: (canvasId: string, data: AutoCodeInput) => canvasClient.post(`/canvas/${canvasId}/auto-code`, data),

  // ─── Merge Questions ───
  mergeQuestions: (canvasId: string, sourceId: string, targetId: string) =>
    canvasClient.post(`/canvas/${canvasId}/questions/merge`, { sourceId, targetId }),

  // ─── Import Narratives (pre-formatted) ───
  importNarratives: (
    canvasId: string,
    data: { narratives: { title: string; content: string; sourceType?: string; sourceId?: string }[] },
  ) => canvasClient.post(`/canvas/${canvasId}/import-narratives`, data),

  // ─── Import from Canvas ───
  importFromCanvas: (canvasId: string, data: { sourceCanvasId: string; transcriptIds: string[] }) =>
    canvasClient.post(`/canvas/${canvasId}/import-from-canvas`, data),

  // ─── Canvas Sharing ───
  shareCanvas: (canvasId: string, options?: { expiresInDays?: number; expiresAt?: string }) =>
    canvasClient.post(`/canvas/${canvasId}/share`, options),

  getShares: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/shares`),

  revokeShare: (canvasId: string, shareId: string) => canvasClient.delete(`/canvas/${canvasId}/share/${shareId}`),

  cloneCanvas: (shareCode: string) => canvasClient.post(`/canvas/clone/${shareCode}`),

  getSharedCanvas: (shareCode: string) => canvasClient.get(`/canvas/shared/${shareCode}`),

  // ─── AI ───
  aiSuggestCodes: (canvasId: string, data: SuggestCodesInput) =>
    canvasClient.post(`/canvas/${canvasId}/ai/suggest-codes`, data),

  // Sprint H — inline AI suggester. Returns ready-to-apply suggestions,
  // not the persisted-to-AiSuggestion-table batch used by the side panel.
  aiSuggestCodesInline: (canvasId: string, data: SuggestCodesInput) =>
    canvasClient.post<{
      success: true;
      data: {
        suggestions: {
          id: string;
          label: string;
          color: string;
          confidence: number;
          reasoning: string;
          isNew: boolean;
        }[];
        cacheHit: boolean;
      };
    }>(`/canvas/${canvasId}/ai/suggest-codes-inline`, data),

  aiAutoCodeTranscript: (canvasId: string, data: AutoCodeTranscriptInput) =>
    canvasClient.post(`/canvas/${canvasId}/ai/auto-code-transcript`, data),

  getAiSuggestions: (canvasId: string, params?: { status?: string; transcriptId?: string }) =>
    canvasClient.get(`/canvas/${canvasId}/ai/suggestions`, { params }),

  updateAiSuggestion: (canvasId: string, suggestionId: string, data: { status: 'accepted' | 'rejected' }) =>
    canvasClient.put(`/canvas/${canvasId}/ai/suggestions/${suggestionId}`, data),

  bulkActionAiSuggestions: (canvasId: string, data: { suggestionIds: string[]; action: 'accepted' | 'rejected' }) =>
    canvasClient.post(`/canvas/${canvasId}/ai/suggestions/bulk-action`, data),

  // IRB-ready AI disclosure: AI's role in this canvas's coding (counts +
  // ready-to-paste methods paragraph), computed from stored provenance.
  getAiDisclosure: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/ai/disclosure`),

  // "AI vs me" agreement: scores the AI's suggestions against this canvas's
  // coded set (precision/recall/F1 + per-code + confidence calibration), so a
  // researcher can see how well the AI agrees with them on their own data.
  getAiAgreement: (canvasId: string) =>
    canvasClient.get<{
      success: boolean;
      data: {
        generatedAt: string;
        ready: boolean;
        basis: string;
        codedSegments: number;
        suggestions: number;
        skippedSuggestions: number;
        precision: number;
        recall: number;
        f1: number;
        tp: number;
        fp: number;
        fn: number;
        perCode: {
          questionId: string;
          code: string;
          precision: number;
          recall: number;
          f1: number;
          tp: number;
          fp: number;
          fn: number;
        }[];
        calibration: {
          band: string;
          min: number;
          max: number;
          count: number;
          matched: number;
          matchedRate: number | null;
        }[];
      };
    }>(`/canvas/${canvasId}/ai/agreement`),

  // ─── Research Assistant ───
  embedCanvasData: (canvasId: string) => canvasClient.post(`/canvas/${canvasId}/ai/embed`),

  chatQuery: (canvasId: string, message: string) => canvasClient.post(`/canvas/${canvasId}/ai/chat`, { message }),

  getChatHistory: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/ai/chat/history`),

  generateSummary: (canvasId: string, data: { sourceType: string; sourceId?: string; summaryType?: string }) =>
    canvasClient.post(`/canvas/${canvasId}/ai/summarize`, data),

  getSummaries: (canvasId: string, params?: { sourceType?: string; sourceId?: string }) =>
    canvasClient.get(`/canvas/${canvasId}/summaries`, { params }),

  updateSummary: (canvasId: string, sid: string, data: { summaryText: string }) =>
    canvasClient.put(`/canvas/${canvasId}/summaries/${sid}`, data),

  // ─── File Upload & Transcription ───
  getPresignedUploadUrl: (canvasId: string, data: { fileName: string; contentType: string; sizeBytes: number }) =>
    canvasClient.post(`/canvas/${canvasId}/upload/presigned`, data),

  confirmUpload: (
    canvasId: string,
    data: { storageKey: string; originalName: string; mimeType: string; sizeBytes: number },
  ) => canvasClient.post(`/canvas/${canvasId}/upload/confirm`, data),

  uploadFileDirect: (canvasId: string, formData: FormData, onProgress?: (pct: number) => void) =>
    canvasClient.post(`/canvas/${canvasId}/upload/direct`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    }),

  startTranscription: (canvasId: string, data: { fileUploadId: string; language?: string }) =>
    canvasClient.post(`/canvas/${canvasId}/transcribe`, data),

  getTranscriptionJob: (canvasId: string, jobId: string) => canvasClient.get(`/canvas/${canvasId}/transcribe/${jobId}`),

  acceptTranscription: (canvasId: string, jobId: string, title?: string) =>
    canvasClient.post(`/canvas/${canvasId}/transcribe/${jobId}/accept`, { title }),

  getTranscriptionAllowance: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/transcribe/allowance`),

  listTranscriptionJobs: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/transcribe`),

  uploadDocument: (canvasId: string, formData: FormData, onProgress?: (pct: number) => void) =>
    canvasClient.post(`/canvas/${canvasId}/documents/upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    }),

  getDocumentFile: (canvasId: string, docId: string) =>
    canvasClient.get(`/canvas/${canvasId}/documents/${docId}/file`, { responseType: 'blob' }),

  updateRegionCoding: (
    canvasId: string,
    docId: string,
    regionId: string,
    data: {
      questionId?: string;
      pageNumber?: number;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      note?: string | null;
    },
  ) => canvasClient.patch(`/canvas/${canvasId}/documents/${docId}/regions/${regionId}`, data),

  // ─── Intercoder Reliability ───
  // Multi-coder agreement (Krippendorff's α) over real coder attribution.
  computeMultiCoderAgreement: (canvasId: string, data: { transcriptId: string; userIds: string[] }) =>
    canvasClient.post(`/canvas/${canvasId}/intercoder/agreement`, data),

  // ─── Collaboration ───
  getCollaborators: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/collaborators`),

  addCollaborator: (
    canvasId: string,
    // confirmSeatCharge / confirmTeamUpgrade + prorationDate: the owner accepted
    // a seat or Pro -> Team quote (services/seatsApi.ts).
    data: {
      email?: string;
      userId?: string;
      role?: string;
      confirmSeatCharge?: true;
      confirmTeamUpgrade?: true;
      prorationDate?: number;
    },
  ) => canvasClient.post(`/canvas/${canvasId}/collaborators`, data),

  removeCollaborator: (canvasId: string, userId: string) =>
    canvasClient.delete(`/canvas/${canvasId}/collaborators/${userId}`),

  // ─── Documents & Region Coding ───
  createDocument: (
    canvasId: string,
    data: {
      fileUploadId: string;
      title: string;
      docType: string;
      pageCount?: number;
      metadata?: Record<string, unknown>;
    },
  ) => canvasClient.post(`/canvas/${canvasId}/documents`, data),

  getDocuments: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/documents`),

  deleteDocument: (canvasId: string, docId: string) => canvasClient.delete(`/canvas/${canvasId}/documents/${docId}`),

  createRegionCoding: (
    canvasId: string,
    docId: string,
    data: {
      questionId: string;
      pageNumber?: number;
      x: number;
      y: number;
      width: number;
      height: number;
      note?: string;
    },
  ) => canvasClient.post(`/canvas/${canvasId}/documents/${docId}/regions`, data),

  getRegionCodings: (canvasId: string, docId: string) =>
    canvasClient.get(`/canvas/${canvasId}/documents/${docId}/regions`),

  deleteRegionCoding: (canvasId: string, docId: string, regionId: string) =>
    canvasClient.delete(`/canvas/${canvasId}/documents/${docId}/regions/${regionId}`),

  // ─── Training Center ───
  createTrainingDocument: (
    canvasId: string,
    data: { transcriptId: string; name: string; instructions?: string; goldCodings: unknown[]; passThreshold?: number },
  ) => canvasClient.post(`/canvas/${canvasId}/training`, data),

  getTrainingDocuments: (canvasId: string) => canvasClient.get(`/canvas/${canvasId}/training`),

  getTrainingDocument: (canvasId: string, docId: string) => canvasClient.get(`/canvas/${canvasId}/training/${docId}`),

  deleteTrainingDocument: (canvasId: string, docId: string) =>
    canvasClient.delete(`/canvas/${canvasId}/training/${docId}`),

  submitTrainingAttempt: (canvasId: string, docId: string, data: { codings: unknown[] }) =>
    canvasClient.post(`/canvas/${canvasId}/training/${docId}/attempt`, data),

  getTrainingAttempts: (canvasId: string, docId: string) =>
    canvasClient.get(`/canvas/${canvasId}/training/${docId}/attempts`),

  // ─── Excel Export ───
  exportExcel: (canvasId: string) =>
    canvasClient.get(`/canvas/${canvasId}/export/excel`, { responseType: 'arraybuffer' }),

  // ─── QDPX Import/Export ───
  exportQdpx: (canvasId: string) =>
    canvasClient.get(`/canvas/${canvasId}/export/qdpx`, { responseType: 'arraybuffer' }),

  importQdpx: (canvasId: string, formData: FormData) =>
    canvasClient.post(`/canvas/${canvasId}/import/qdpx`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  // ─── Repository & Insights ───
  getRepositories: () => canvasClient.get('/repositories'),

  createRepository: (data: { name: string; description?: string; canvasIds?: string[] }) =>
    canvasClient.post('/repositories', data),

  deleteRepository: (repoId: string) => canvasClient.delete(`/repositories/${repoId}`),

  getInsights: (repoId: string) => canvasClient.get(`/repositories/${repoId}/insights`),

  createInsight: (repoId: string, data: { title: string; content: string; type?: string }) =>
    canvasClient.post(`/repositories/${repoId}/insights`, data),

  deleteInsight: (repoId: string, insightId: string) =>
    canvasClient.delete(`/repositories/${repoId}/insights/${insightId}`),

  // ─── Integrations ───
  // Provider connections are retired (POST /integrations/connect returns 410).
  // List + delete remain so a user can see and erase credentials stored by
  // earlier builds.
  getIntegrations: () => canvasClient.get('/integrations'),

  disconnectIntegration: (integrationId: string) => canvasClient.delete(`/integrations/${integrationId}`),
};

// ─── Auth API ───

export const authApi = {
  // Legacy access-code auth
  login: (dashboardCode: string) => canvasClient.post('/auth', { dashboardCode }),

  register: (name: string, role?: string) => canvasClient.post('/auth/register', { name, role }),

  // Email auth
  emailSignup: (email: string, password: string, name: string, marketingConsent = false) =>
    canvasClient.post('/auth/signup', { email, password, name, marketingConsent }),

  emailLogin: (email: string, password: string) => canvasClient.post('/auth/email-login', { email, password }),

  googleLogin: (credential: string) => canvasClient.post('/auth/google', { credential }),

  forgotPassword: (email: string) => canvasClient.post('/auth/forgot-password', { email }),

  resetPassword: (email: string, token: string, newPassword: string) =>
    canvasClient.post('/auth/reset-password', { email, token, newPassword }),

  // "Did you set up this workspace?", asked after some password resets.
  answerAccessReview: (answer: 'yes' | 'no') => canvasClient.post('/auth/access-review', { answer }),

  // Read-only: what the confirmation page shows. Never changes the account.
  verifyEmailDetails: (email: string, token: string) =>
    canvasClient.post('/auth/verify-email/details', { email, token }),

  // The only call that acts on a verification link; sent from the
  // confirmation page after the person answers "Did you create this account?".
  confirmEmailVerification: (email: string, token: string, decision: 'yes' | 'no' | 'reset', password?: string) =>
    canvasClient.post('/auth/verify-email', { email, token, decision, ...(password ? { password } : {}) }),

  resendVerification: () => canvasClient.post('/auth/resend-verification'),

  // Clears the httpOnly jwt cookie on the server. Safe to call even when
  // unauthenticated; the route doesn't require a valid session.
  logout: () => canvasClient.post('/auth/logout'),

  getMe: () => canvasClient.get('/auth/me'),

  linkAccount: (email: string, password: string, name?: string) =>
    canvasClient.post('/auth/link-account', { email, password, name }),

  updateProfile: (data: { name?: string; email?: string }) => canvasClient.put('/auth/profile', data),

  changePassword: (currentPassword: string, newPassword: string) =>
    canvasClient.put('/auth/change-password', { currentPassword, newPassword }),

  exportAccount: () => canvasClient.get('/auth/export', { responseType: 'blob' }),

  deleteAccount: (confirmation: string, hasPassword: boolean, deleteLegacyCanvases = false) =>
    canvasClient.delete('/auth/account', {
      data: {
        ...(hasPassword ? { password: confirmation } : { confirmation }),
        // Canvases owned only through a legacy access code are NOT cascaded by
        // account deletion. They are kept unless the user asks for them too.
        deleteLegacyCanvases,
      },
    }),
};

export const publicEmailApi = {
  subscribeNewsletter: (email: string) => canvasClient.post('/email/newsletter/subscribe', { email }),
};

// ─── AI Settings API ───

export const aiSettingsApi = {
  getSettings: () => canvasClient.get('/ai-settings'),

  updateSettings: (data: { provider: string; apiKey: string; model?: string; embeddingModel?: string }) =>
    canvasClient.put('/ai-settings', data),

  deleteSettings: () => canvasClient.delete('/ai-settings'),

  /** Owner setting: let collaborators transcribe into your canvases on your key. */
  updateSharing: (shareWithCollaborators: boolean) =>
    canvasClient.put('/ai-settings/sharing', { shareWithCollaborators }),
};

// ─── Team API ───

export const teamApi = {
  list: () => canvasClient.get('/teams'),

  create: (name: string) => canvasClient.post('/teams', { name }),

  get: (teamId: string) => canvasClient.get(`/teams/${teamId}`),

  invite: (
    teamId: string,
    email: string,
    seat?: { confirmSeatCharge: true; prorationDate: number } | { confirmTeamUpgrade: true; prorationDate: number },
  ) => canvasClient.post(`/teams/${teamId}/members`, { email, ...(seat ?? {}) }),

  removeMember: (teamId: string, userId: string) => canvasClient.delete(`/teams/${teamId}/members/${userId}`),

  deleteTeam: (teamId: string) => canvasClient.delete(`/teams/${teamId}`),
};

// ─── Billing API ───

export const billingApi = {
  createCheckout: (priceId: string, plan: string) => canvasClient.post('/billing/create-checkout', { priceId, plan }),

  createPortal: () => canvasClient.post('/billing/create-portal'),

  getSubscription: () => canvasClient.get('/billing/subscription'),
};

// ─── Calendar API ───

export interface CalendarEventInput {
  title: string;
  description?: string;
  startDate: string;
  endDate?: string;
  allDay?: boolean;
  type?: 'milestone' | 'deadline' | 'session' | 'review';
  color?: string;
  reminder?: number;
  canvasId?: string;
  teamId?: string;
}

export const calendarApi = {
  getEvents: (params?: { from?: string; to?: string; type?: string; canvasId?: string }) =>
    canvasClient.get('/calendar/events', { params }),

  createEvent: (data: CalendarEventInput) => canvasClient.post('/calendar/events', data),

  updateEvent: (id: string, data: Partial<CalendarEventInput>) => canvasClient.put(`/calendar/events/${id}`, data),

  deleteEvent: (id: string) => canvasClient.delete(`/calendar/events/${id}`),

  exportIcal: () => canvasClient.get('/calendar/export.ics', { responseType: 'blob' }),
};

// ─── Notification API ───

export const notificationApi = {
  getNotifications: (params?: { page?: number; limit?: number; unreadOnly?: boolean }) =>
    canvasClient.get('/notifications', { params }),

  markAsRead: (id: string) => canvasClient.put(`/notifications/${id}/read`),

  markAllAsRead: () => canvasClient.put('/notifications/read-all'),

  deleteNotification: (id: string) => canvasClient.delete(`/notifications/${id}`),
};

// ─── Report API ───

export const reportApi = {
  getSchedules: () => canvasClient.get('/reports/schedules'),

  createSchedule: (data: { canvasId?: string; teamId?: string; frequency?: string; dayOfWeek?: number }) =>
    canvasClient.post('/reports/schedule', data),

  updateSchedule: (id: string, data: { frequency?: string; dayOfWeek?: number; enabled?: boolean }) =>
    canvasClient.put(`/reports/schedules/${id}`, data),

  deleteSchedule: (id: string) => canvasClient.delete(`/reports/schedules/${id}`),

  generateReport: (canvasId?: string) => canvasClient.post('/reports/generate', { canvasId }),
};

// ─── Email Preferences ───

export interface EmailPreferences {
  lifecycle: boolean;
  productUpdates: boolean;
  trainingTips: boolean;
  inactivityNudges: boolean;
  unsubscribedAt: string | null;
}

export const emailApi = {
  getPreferences: () => canvasClient.get('/email/preferences'),
  updatePreferences: (data: Partial<Omit<EmailPreferences, 'unsubscribedAt'>>) =>
    canvasClient.put('/email/preferences', data),
};

// ─── WISEShift Bridge Client (for importing narratives from WISEShift) ───

export function createWiseShiftBridge(baseUrl: string, dashboardCode: string) {
  const client = axios.create({
    baseURL: baseUrl,
    headers: {
      'Content-Type': 'application/json',
      'x-dashboard-code': dashboardCode,
    },
    timeout: 10000,
  });

  return {
    getNarratives: (params: { ids?: string; assessmentId?: string }) =>
      client.get('/api/v1/research/narratives', { params }),

    getAssessments: () => client.get('/api/v1/research/assessments'),
  };
}

// ─── Admin API ───

function adminHeaders(adminKey: string) {
  return { headers: { 'x-admin-key': adminKey } };
}

export const adminApi = {
  getDashboard: (adminKey: string) => canvasClient.get('/admin/dashboard', adminHeaders(adminKey)),

  getUsage: (adminKey: string, params?: { period?: string }) =>
    canvasClient.get('/admin/usage', { ...adminHeaders(adminKey), params }),

  getUsers: (
    adminKey: string,
    params?: { page?: number; perPage?: number; search?: string; sortField?: string; sortDir?: string },
  ) => canvasClient.get('/admin/users', { ...adminHeaders(adminKey), params }),

  getUserDetail: (adminKey: string, userId: string) =>
    canvasClient.get(`/admin/users/${userId}`, adminHeaders(adminKey)),

  getBilling: (adminKey: string) => canvasClient.get('/admin/billing', adminHeaders(adminKey)),

  getHealth: (adminKey: string) => canvasClient.get('/admin/health', adminHeaders(adminKey)),

  getActivity: (adminKey: string, params?: { page?: number; perPage?: number; action?: string }) =>
    canvasClient.get('/admin/activity', { ...adminHeaders(adminKey), params }),

  getFeatures: (adminKey: string) => canvasClient.get('/admin/features', adminHeaders(adminKey)),

  getEmailStats: (adminKey: string) => canvasClient.get('/admin/email/stats', adminHeaders(adminKey)),

  getEmailCampaigns: (adminKey: string) => canvasClient.get('/admin/email/campaigns', adminHeaders(adminKey)),

  createEmailCampaign: (
    adminKey: string,
    data: {
      title: string;
      subject: string;
      previewText?: string;
      bodyHtml: string;
      ctaLabel?: string;
      ctaUrl?: string;
      audience?: string;
    },
  ) => canvasClient.post('/admin/email/campaigns', data, adminHeaders(adminKey)),

  sendEmailCampaign: (adminKey: string, id: string) =>
    canvasClient.post(`/admin/email/campaigns/${id}/send`, {}, adminHeaders(adminKey)),

  getPilotFeedback: (adminKey: string, params?: { page?: number; limit?: number }) =>
    canvasClient.get('/admin/pilot/feedback', { ...adminHeaders(adminKey), params }),
};

export interface CanvasTemplate {
  id: string;
  name: string;
  description: string | null;
  category: string;
  method: string | null;
  sampleQuestions: { text: string; color: string }[];
  sampleTranscript: string;
  sampleMemos: { title: string; content: string }[] | null;
  isPublic: boolean;
}

export const templateApi = {
  list: () => canvasClient.get<{ success: true; data: CanvasTemplate[] }>('/canvas/templates'),

  instantiate: (templateId: string, body: { canvasName?: string; includeSampleData?: boolean } = {}) =>
    canvasClient.post<{ success: true; data: { id: string; name: string } }>(
      `/canvas/templates/${templateId}/instantiate`,
      body,
    ),
};

export interface OnboardingState {
  state: Record<string, unknown> | null;
  completedAt: string | null;
  legacy: boolean;
}

export const onboardingApi = {
  get: () => canvasClient.get<{ success: true; data: OnboardingState }>('/user/onboarding'),

  patch: (state: Record<string, unknown>) =>
    canvasClient.patch<{ success: true; data: { state: Record<string, unknown> } }>('/user/onboarding', { state }),

  complete: () => canvasClient.post<{ success: true }>('/user/onboarding/complete'),
};
