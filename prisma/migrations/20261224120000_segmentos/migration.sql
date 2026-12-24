-- Una campaña puede dirigirse a vistas guardadas de contactos (segmentos), además de a listas.
CREATE TABLE "CampaignView" (
    "campaignId" TEXT NOT NULL,
    "viewId" TEXT NOT NULL,

    CONSTRAINT "CampaignView_pkey" PRIMARY KEY ("campaignId","viewId")
);

ALTER TABLE "CampaignView" ADD CONSTRAINT "CampaignView_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CampaignView" ADD CONSTRAINT "CampaignView_viewId_fkey" FOREIGN KEY ("viewId") REFERENCES "SavedView"("id") ON DELETE CASCADE ON UPDATE CASCADE;
