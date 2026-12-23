declare namespace Express {
  interface Request {
    // Legacy access-code auth
    dashboardAccessId?: string;
    dashboardAccess?: {
      id: string;
      name: string;
      role: string;
      userId?: string | null;
    };
    // Email auth
    userId?: string;
    userPlan?: string;
    userRole?: string;
    // Per-request LLM provider (set by resolveAiConfig middleware)
    llmProvider?: import('../lib/llm.js').LlmProvider;
    // Set by ensureOwnsCanvas middleware
    canvas?: import('@prisma/client').CodingCanvas;
  }
}
