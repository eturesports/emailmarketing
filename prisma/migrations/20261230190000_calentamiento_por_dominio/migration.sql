-- El arranque gradual pasa a llevarse por dominio de envío. Hasta ahora todo lo
-- enviado por Resend se anotaba junto, en la clave «resend», que sigue siendo la
-- del plan contratado. Aquí se reparte el histórico entre los dominios que lo
-- enviaron, para que ninguno vuelva a empezar el calentamiento desde cero.

INSERT INTO "SendLog" (id, "quotaKey", hour, count)
SELECT 'dom_' || md5(s.domain || s.hour), 'resend:' || s.domain, s.hour, s.total
FROM (
  SELECT lower(split_part(se."fromEmail", '@', 2)) AS domain,
         to_char(r."sentAt", 'YYYY-MM-DD"T"HH24') AS hour,
         COUNT(*)::int AS total
  FROM "Recipient" r
  JOIN "Sender" se ON se.id = r."senderId"
  WHERE se.transport = 'RESEND' AND r."sentAt" IS NOT NULL
  GROUP BY 1, 2
) s
ON CONFLICT ("quotaKey", hour) DO NOTHING;
