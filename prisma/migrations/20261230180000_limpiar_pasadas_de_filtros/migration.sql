-- Limpieza puntual, pedida por la empresa: la primera campaña salió antes de que
-- el seguimiento descartase las pasadas de los filtros de correo, que abren el
-- mensaje y pulsan todos sus enlaces nada más recibirlo. Se borran las aperturas
-- y los clics registrados en los cinco minutos siguientes a cada envío de esa
-- tarde y se recalculan los contadores con lo que queda.

DELETE FROM "Event" e
USING "Recipient" r
WHERE e."recipientId" = r.id
  AND e.type IN ('OPEN', 'CLICK')
  AND r."sentAt" >= '2026-12-29 14:00:00'
  AND r."sentAt" < '2026-12-30 00:00:00'
  AND e."createdAt" < r."sentAt" + interval '5 minutes';

UPDATE "Recipient" r
SET "openCount" = s.opens,
    "clickCount" = s.clicks,
    "firstOpenedAt" = s.first_seen,
    "lastOpenedAt" = COALESCE(s.last_open, s.first_seen),
    "firstClickedAt" = s.first_click
FROM (
  SELECT r2.id,
         COUNT(e.id) FILTER (WHERE e.type = 'OPEN') AS opens,
         COUNT(e.id) FILTER (WHERE e.type = 'CLICK') AS clicks,
         MIN(e."createdAt") AS first_seen,
         MAX(e."createdAt") FILTER (WHERE e.type = 'OPEN') AS last_open,
         MIN(e."createdAt") FILTER (WHERE e.type = 'CLICK') AS first_click
  FROM "Recipient" r2
  LEFT JOIN "Event" e ON e."recipientId" = r2.id AND e.type IN ('OPEN', 'CLICK')
  WHERE r2."sentAt" >= '2026-12-29 14:00:00' AND r2."sentAt" < '2026-12-30 00:00:00'
  GROUP BY r2.id
) s
WHERE r.id = s.id;

UPDATE "Campaign" c
SET "openCount" = (SELECT COUNT(*) FROM "Recipient" r WHERE r."campaignId" = c.id AND r."firstOpenedAt" IS NOT NULL),
    "clickCount" = (SELECT COUNT(*) FROM "Recipient" r WHERE r."campaignId" = c.id AND r."firstClickedAt" IS NOT NULL)
WHERE c.id IN (
  SELECT DISTINCT r."campaignId" FROM "Recipient" r
  WHERE r."sentAt" >= '2026-12-29 14:00:00' AND r."sentAt" < '2026-12-30 00:00:00'
);
