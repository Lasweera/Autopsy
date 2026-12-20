-- CreateTable
CREATE TABLE "Assumption" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "elementIds" UUID[],
    "elementLabels" TEXT[],
    "statement" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "reviewDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Assumption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Decision" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "context" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "consequences" TEXT NOT NULL,
    "reviewCondition" TEXT NOT NULL,
    "alternatives" JSONB NOT NULL,
    "evidenceIds" UUID[],
    "assumptionIds" UUID[],
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "supersededById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Decision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Assumption_projectId_reviewDate_idx" ON "Assumption"("projectId", "reviewDate");

-- CreateIndex
CREATE INDEX "Decision_projectId_createdAt_idx" ON "Decision"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "Assumption" ADD CONSTRAINT "Assumption_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
