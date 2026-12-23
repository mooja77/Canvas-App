-- Access paused on an account until its owner answers "Did you set up this
-- workspace?" after a password reset. See apps/backend/src/lib/accessHold.ts.
CREATE TABLE "AccessHold" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "answer" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessHold_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AccessHold_userId_answer_idx" ON "AccessHold"("userId", "answer");

ALTER TABLE "AccessHold" ADD CONSTRAINT "AccessHold_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
