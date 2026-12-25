CREATE TABLE "SenderScore" (
    "senderId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    CONSTRAINT "SenderScore_pkey" PRIMARY KEY ("senderId","day")
);
ALTER TABLE "SenderScore" ADD CONSTRAINT "SenderScore_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "Sender"("id") ON DELETE CASCADE ON UPDATE CASCADE;
