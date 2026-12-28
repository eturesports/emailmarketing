-- Campañas que envían directamente a las personas de una hoja de Google.
ALTER TABLE "Campaign" ADD COLUMN "sheetSource" JSONB;
ALTER TABLE "ContactList" ADD COLUMN "sheetCampaignId" TEXT;
CREATE UNIQUE INDEX "ContactList_sheetCampaignId_key" ON "ContactList"("sheetCampaignId");
ALTER TABLE "ContactList" ADD CONSTRAINT "ContactList_sheetCampaignId_fkey"
  FOREIGN KEY ("sheetCampaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SheetRow" (
  "campaignId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  CONSTRAINT "SheetRow_pkey" PRIMARY KEY ("campaignId", "email")
);
ALTER TABLE "SheetRow" ADD CONSTRAINT "SheetRow_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
