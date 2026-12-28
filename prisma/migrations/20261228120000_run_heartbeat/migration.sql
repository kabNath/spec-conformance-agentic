-- Runs that a killed process leaves `running` can be found (heartbeatAt) and described (progress), then marked `interrupted`.
-- AlterTable
ALTER TABLE "ConformanceRun" ADD COLUMN     "heartbeatAt" TIMESTAMP(3),
ADD COLUMN     "progress" JSONB;

-- CreateIndex
CREATE INDEX "ConformanceRun_status_heartbeatAt_idx" ON "ConformanceRun"("status", "heartbeatAt");
