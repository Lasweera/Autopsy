-- CreateTable
CREATE TABLE "Investigation" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "rulesetVersion" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "resultHash" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Investigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Finding" (
    "investigationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "ruleId" TEXT NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "severity" TEXT NOT NULL,
    "detail" JSONB NOT NULL,

    CONSTRAINT "Finding_pkey" PRIMARY KEY ("investigationId","key")
);

-- CreateIndex
CREATE INDEX "Investigation_versionId_createdAt_idx" ON "Investigation"("versionId", "createdAt");

-- CreateIndex
CREATE INDEX "Finding_investigationId_position_idx" ON "Finding"("investigationId", "position");

-- AddForeignKey
ALTER TABLE "Investigation" ADD CONSTRAINT "Investigation_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ArchitectureVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
