# Campañas por Resend sin pagar por contactos: diseño

Estado: aprobado en conversación el 2026-12-23.

## Para qué
Enviar campañas a contactos de Estados Unidos que dieron permiso explícito, por la
API de envío de Resend (se paga por correo, plan Pro de 50.000/mes) y no por sus
Broadcasts (se paga por contacto). Todo automático una vez elegidas lista,
plantilla y fecha.

## Enfoques
- **Terminar Eture Mailer (elegido).** Ya tiene contactos, listas, plantillas,
  campañas, seguimientos y bajas. Le faltan los lotes y las protecciones.
- Broadcasts de Resend: cobra por contacto; descartado por el negocio.
- App nueva o n8n: repetir lo que ya hay.
- Vía aparte por Gmail para contactos sin permiso: descartada; todos lo dieron.

## Reglas
1. **Permiso.** Cada contacto guarda origen y fecha del permiso. Sin los dos se
   guarda, pero no se le envía nada. Una dirección pública no es un permiso.
2. **Bajas.** Una importación nunca reactiva a quien se dio de baja.
3. **Lotes.** Hasta 100 por petición, con clave de idempotencia y contenido
   guardado: un reintento manda exactamente lo mismo. Si no se sabe si un lote
   salió y ya pasó la vida de la clave (24 h), no se reenvía: se marca para revisar.
4. **Una sola pasada a la vez** en toda la instalación.
5. **Arranque gradual** para Resend: 150, 250, 400, 700, 1.000, 1.500, 2.500,
   4.000, 6.000, 10.000 al día y después el tope de Ajustes. Sólo sube de nivel un
   día que alcanzó la mitad de su tope; 30 días parado vuelve al principio.
6. **Freno.** Sobre los envíos de Resend de los últimos 30 días: se pausa con
   rebotes >= 3 % (mínimo 5) o quejas >= 0,06 % (mínimo 2). Los límites de Resend son
   4 % y 0,08 %. Reanudar exige un administrador y confirmación expresa, y
   reinicia la cuenta. Con volúmenes pequeños una sola queja ya supera el
   porcentaje: por eso hay mínimos.
7. **Horario.** De lunes a viernes, de 10:00 a 18:00 de Nueva York, activado por
   defecto y desactivable por campaña.
8. **Pie obligatorio** con empresa, dirección postal, motivo y baja. En inglés, o
   en español si el idioma del contacto es español. Sin dirección postal guardada
   no se puede enviar. Por Resend, la baja no se puede quitar.
9. **Seguimientos** a quien no hizo clic, por defecto.
10. No se mezclan remitentes de Google y de Resend en una campaña.

## Fuera de alcance
Alta automática desde la web, detección de respuestas, contactos dentro de Resend.

## Despliegue
Vercel (equipo Eture) con PostgreSQL y un subdominio de envío sólo para marketing.
Ningún correo a la lista real sin visto bueno expreso.
