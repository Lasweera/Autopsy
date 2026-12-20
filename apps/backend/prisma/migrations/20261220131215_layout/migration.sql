-- CreateTable
CREATE TABLE "ProjectLayout" (
    "projectId" UUID NOT NULL,
    "positions" JSONB NOT NULL,

    CONSTRAINT "ProjectLayout_pkey" PRIMARY KEY ("projectId")
);

-- AddForeignKey
ALTER TABLE "ProjectLayout" ADD CONSTRAINT "ProjectLayout_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
