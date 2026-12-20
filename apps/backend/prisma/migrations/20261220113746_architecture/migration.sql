-- CreateEnum
CREATE TYPE "VersionStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchitectureVersion" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "status" "VersionStatus" NOT NULL DEFAULT 'DRAFT',
    "number" INTEGER,
    "parentVersionId" UUID,
    "changeSummary" TEXT,
    "schemaVersion" INTEGER NOT NULL,
    "contentHash" TEXT,
    "snapshot" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ArchitectureVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchitectureNode" (
    "versionId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "externalId" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT,
    "criticality" TEXT NOT NULL,
    "environment" TEXT,
    "properties" JSONB NOT NULL,
    "tags" TEXT[],
    "provenance" JSONB NOT NULL,

    CONSTRAINT "ArchitectureNode_pkey" PRIMARY KEY ("versionId","id")
);

-- CreateTable
CREATE TABLE "ArchitectureEdge" (
    "versionId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sourceNodeId" UUID NOT NULL,
    "targetNodeId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "properties" JSONB NOT NULL,
    "verificationStatus" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION,
    "confidenceReason" TEXT,
    "provenance" JSONB NOT NULL,

    CONSTRAINT "ArchitectureEdge_pkey" PRIMARY KEY ("versionId","id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "workspaceId" UUID,
    "action" TEXT NOT NULL,
    "targetId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "ArchitectureVersion_projectId_status_idx" ON "ArchitectureVersion"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ArchitectureVersion_projectId_number_key" ON "ArchitectureVersion"("projectId", "number");

-- CreateIndex
CREATE INDEX "ArchitectureEdge_versionId_sourceNodeId_idx" ON "ArchitectureEdge"("versionId", "sourceNodeId");

-- CreateIndex
CREATE INDEX "ArchitectureEdge_versionId_targetNodeId_idx" ON "ArchitectureEdge"("versionId", "targetNodeId");

-- CreateIndex
CREATE INDEX "AuditEvent_workspaceId_createdAt_idx" ON "AuditEvent"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchitectureVersion" ADD CONSTRAINT "ArchitectureVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchitectureVersion" ADD CONSTRAINT "ArchitectureVersion_parentVersionId_fkey" FOREIGN KEY ("parentVersionId") REFERENCES "ArchitectureVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchitectureNode" ADD CONSTRAINT "ArchitectureNode_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ArchitectureVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchitectureEdge" ADD CONSTRAINT "ArchitectureEdge_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ArchitectureVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchitectureEdge" ADD CONSTRAINT "ArchitectureEdge_versionId_sourceNodeId_fkey" FOREIGN KEY ("versionId", "sourceNodeId") REFERENCES "ArchitectureNode"("versionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchitectureEdge" ADD CONSTRAINT "ArchitectureEdge_versionId_targetNodeId_fkey" FOREIGN KEY ("versionId", "targetNodeId") REFERENCES "ArchitectureNode"("versionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Added by hand (ADR-004): published architecture versions cannot change.
ALTER TABLE "ArchitectureEdge" ADD CONSTRAINT "ArchitectureEdge_confidence_range"
  CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1));

CREATE FUNCTION autopsy_guard_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'PUBLISHED' THEN
    RAISE EXCEPTION 'Published architecture versions are immutable';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE TRIGGER "ArchitectureVersion_immutable"
  BEFORE UPDATE OR DELETE ON "ArchitectureVersion"
  FOR EACH ROW EXECUTE FUNCTION autopsy_guard_version();

CREATE FUNCTION autopsy_guard_element() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ArchitectureVersion"
    WHERE "status" = 'PUBLISHED'
      AND "id" IN (
        CASE WHEN TG_OP <> 'INSERT' THEN OLD."versionId" END,
        CASE WHEN TG_OP <> 'DELETE' THEN NEW."versionId" END
      )
  ) THEN
    RAISE EXCEPTION 'Published architecture versions are immutable';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE TRIGGER "ArchitectureNode_immutable"
  BEFORE INSERT OR UPDATE OR DELETE ON "ArchitectureNode"
  FOR EACH ROW EXECUTE FUNCTION autopsy_guard_element();

CREATE TRIGGER "ArchitectureEdge_immutable"
  BEFORE INSERT OR UPDATE OR DELETE ON "ArchitectureEdge"
  FOR EACH ROW EXECUTE FUNCTION autopsy_guard_element();
