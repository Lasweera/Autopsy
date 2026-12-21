-- CreateTable
CREATE TABLE "CollectorToken" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CollectorToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CollectorToken_tokenHash_key" ON "CollectorToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CollectorToken_projectId_idx" ON "CollectorToken"("projectId");

-- AddForeignKey
ALTER TABLE "CollectorToken" ADD CONSTRAINT "CollectorToken_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

