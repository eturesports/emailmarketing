# Eture Women's Soccer, founding class

Secuencia de 4 correos para jugadoras y familias, en inglés y en español.
Promociona las dos entradas al programa femenino de Valencia: High School y
Gap Year. El precio no aparece en ningún correo: se confirma en la llamada.

    node campaigns/wsoc-founding-class/build.mjs

Genera `out/en/*.html`, `out/es/*.html` y `preview.html` (todos los correos en
una página, con asunto y preheader).

## Secuencia

| # | Cuándo | A quién | Asunto (EN) | Asunto (ES) |
| - | ------ | ------- | ----------- | ----------- |
| 1 | Día 0 | Todos | One season in Spain to find out how far you can go | Una temporada en España para saber hasta dónde puedes llegar |
| 2 | Día 4 (96 h) | No hizo clic | What your week in Valencia looks like | Así es tu semana en Valencia |
| 3 | Día 9 (216 h) | No hizo clic | College is not the fallback | La universidad no es el plan B |
| 4 | Día 15 (360 h) | No abrió | A short note from the founders | Una nota breve de los fundadores |

## Montarla en el mailer

Una campaña por idioma, cada una con su lista.

1. **Campaña nueva**: asunto y HTML del correo 1.
2. **Secuencia**: tres pasos con el HTML de los correos 2, 3 y 4, la espera en
   horas de la tabla y la condición (`NO_CLICK`, `NO_CLICK`, `NO_OPEN`).
   Con el asunto del paso vacío sale en el mismo hilo que el correo 1; con el
   asunto de la tabla sale como correo nuevo.
3. **Remitente**: una persona de admisiones, no un buzón genérico. El correo 4
   invita a responder, así que las respuestas tienen que llegar a alguien.
4. Envío de prueba antes de programar.

## Notas

- El pie de baja lo añade el mailer; hoy sale en español también en la
  campaña en inglés.
- Los enlaces llevan `utm_campaign=wsoc-founding-class` y un `utm_content`
  distinto por idioma, correo y botón.
- Cifras: 729 jugadores y 437 plazas en División I salen de la base de
  operaciones de Eture (diciembre de 2026). Las del fútbol universitario
  femenino (más de 1.000 programas NCAA, más de 340 en División I) son las que
  publica wsoc.eturesports.com.
- El correo 4 va firmado por Jaime y Ximo Miralles: necesita su visto bueno.
- La primera promoción es la de la temporada 2027–28 (confirmado por el
  negocio). Ningún correo da fecha de inicio: se confirma con admisiones.
