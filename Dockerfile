# ─── Stage 1: Install dependencies ───
FROM node:22.23.4-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/

RUN npm ci --ignore-scripts

# ─── Stage 2: Build shared types ───
FROM deps AS build-shared
WORKDIR /app

COPY tsconfig.base.json ./
COPY shared/ shared/
RUN npm run build -w shared

# ─── Stage 3: Build frontend ───
FROM build-shared AS build-frontend
WORKDIR /app

ARG VITE_LEGAL_PAGES_44PX_ENABLED=""
ENV VITE_LEGAL_PAGES_44PX_ENABLED=${VITE_LEGAL_PAGES_44PX_ENABLED}
ARG VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED=""
ENV VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED=${VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED}
ARG VITE_QC_WALK_FIX_ENABLED=""
ENV VITE_QC_WALK_FIX_ENABLED=${VITE_QC_WALK_FIX_ENABLED}

COPY apps/frontend/ apps/frontend/
# Ease-of-use switches (empty default = OFF until set at build time)
ARG VITE_GUIDE_QUICK_JUMP_ENABLED=""
ARG VITE_FOOTER_THEME_44PX_ENABLED=""
ARG VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED=""
ARG VITE_MOBILE_COURSE_44PX_ENABLED=""
ARG VITE_MOBILE_PILOT_44PX_ENABLED=""
ARG VITE_MOBILE_HDYHAU_PROMPT_44PX_ENABLED=""
ARG VITE_MOBILE_TRIAL_BANNER_44PX_ENABLED=""
ARG VITE_MOBILE_FEATURE_TOOLTIP_44PX_ENABLED=""
ARG VITE_QC_WALK_EASE_ENABLED=""
ARG VITE_CHAPTER_SHELL_EASE_ENABLED=""
ARG VITE_EASE_QUALCANVAS_STUDY_TOOLS=""
ARG VITE_MOBILE_AI_SETUP_BANNER_44PX_ENABLED=""
ARG VITE_MOBILE_NOT_FOUND_44PX_ENABLED=""
ARG VITE_MOBILE_TIER_CARD_44PX_ENABLED=""
ARG VITE_REPOSITORY_PLAIN_UX=""
ARG VITE_TRUST_AI_PLAIN_UX=""
ARG VITE_TEAM_FIRST_RUN_PLAIN_UX=""
ARG VITE_MOBILE_FIRST_RUN_ENABLED=""
ENV VITE_GUIDE_QUICK_JUMP_ENABLED=${VITE_GUIDE_QUICK_JUMP_ENABLED} \
    VITE_FOOTER_THEME_44PX_ENABLED=${VITE_FOOTER_THEME_44PX_ENABLED} \
    VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED=${VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED} \
    VITE_MOBILE_COURSE_44PX_ENABLED=${VITE_MOBILE_COURSE_44PX_ENABLED} \
    VITE_MOBILE_PILOT_44PX_ENABLED=${VITE_MOBILE_PILOT_44PX_ENABLED} \
    VITE_MOBILE_HDYHAU_PROMPT_44PX_ENABLED=${VITE_MOBILE_HDYHAU_PROMPT_44PX_ENABLED} \
    VITE_MOBILE_TRIAL_BANNER_44PX_ENABLED=${VITE_MOBILE_TRIAL_BANNER_44PX_ENABLED} \
    VITE_MOBILE_FEATURE_TOOLTIP_44PX_ENABLED=${VITE_MOBILE_FEATURE_TOOLTIP_44PX_ENABLED} \
    VITE_QC_WALK_EASE_ENABLED=${VITE_QC_WALK_EASE_ENABLED} \
    VITE_CHAPTER_SHELL_EASE_ENABLED=${VITE_CHAPTER_SHELL_EASE_ENABLED} \
    VITE_EASE_QUALCANVAS_STUDY_TOOLS=${VITE_EASE_QUALCANVAS_STUDY_TOOLS} \
    VITE_MOBILE_AI_SETUP_BANNER_44PX_ENABLED=${VITE_MOBILE_AI_SETUP_BANNER_44PX_ENABLED} \
    VITE_MOBILE_NOT_FOUND_44PX_ENABLED=${VITE_MOBILE_NOT_FOUND_44PX_ENABLED} \
    VITE_MOBILE_TIER_CARD_44PX_ENABLED=${VITE_MOBILE_TIER_CARD_44PX_ENABLED} \
    VITE_REPOSITORY_PLAIN_UX=${VITE_REPOSITORY_PLAIN_UX} \
    VITE_TRUST_AI_PLAIN_UX=${VITE_TRUST_AI_PLAIN_UX} \
    VITE_TEAM_FIRST_RUN_PLAIN_UX=${VITE_TEAM_FIRST_RUN_PLAIN_UX} \
    VITE_MOBILE_FIRST_RUN_ENABLED=${VITE_MOBILE_FIRST_RUN_ENABLED}
# Off unless set to true.
ARG VITE_UPGRADE_PATH_PLAIN_UX_ENABLED=""
ENV VITE_UPGRADE_PATH_PLAIN_UX_ENABLED=$VITE_UPGRADE_PATH_PLAIN_UX_ENABLED
RUN npm run build -w apps/frontend

# ─── Stage 4: Build backend ───
FROM build-shared AS build-backend
WORKDIR /app

COPY apps/backend/prisma/ apps/backend/prisma/
COPY apps/backend/src/ apps/backend/src/
COPY apps/backend/tsconfig.json apps/backend/
COPY tsconfig.base.json ./
RUN npm run build -w apps/backend

# ─── Stage 5: Production image ───
FROM node:22.23.4-alpine AS production
WORKDIR /app

ENV NODE_ENV=production

# Copy package files and install production deps only
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci --omit=dev --ignore-scripts

# Copy built artifacts
COPY --from=build-shared /app/shared/dist/ shared/dist/
COPY --from=build-shared /app/shared/package.json shared/
COPY --from=build-backend /app/apps/backend/dist/ apps/backend/dist/
COPY --from=build-backend /app/apps/backend/prisma/ apps/backend/prisma/
COPY --from=build-frontend /app/apps/frontend/dist/ apps/frontend/dist/

# Generate Prisma client for production
RUN cd apps/backend && npx prisma generate

EXPOSE ${PORT:-3007}

# Run as non-root user for security
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:${PORT:-3007}/health || exit 1

WORKDIR /app/apps/backend
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
