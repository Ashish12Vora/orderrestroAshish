-- Webhook subscriptions an integration API key made for itself.
ALTER TABLE "webhook_endpoints" ADD COLUMN "integrationKeyId" TEXT;
ALTER TABLE "webhook_endpoints" ADD COLUMN "branchId" TEXT;
CREATE INDEX "webhook_endpoints_integrationKeyId_idx" ON "webhook_endpoints"("integrationKeyId");
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_integrationKeyId_fkey" FOREIGN KEY ("integrationKeyId") REFERENCES "integration_api_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
