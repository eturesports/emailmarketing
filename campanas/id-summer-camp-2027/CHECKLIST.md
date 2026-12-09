# Antes de enviar

## Firmas
- [ ] **Tu nombre** en las cartas 2 y 4 (`SIGNERS.marketing` en `emails.mjs`;
      ahora pone `[TU NOMBRE Y APELLIDO]`), y volver a ejecutar `build.mjs`.
- [ ] **Adam lee y aprueba las cartas 1, 3 y 5** antes de enviarlas: van en
      primera persona con su nombre. En concreto: «hoy sigo jugando en el
      Vinaròs CF» (lo dice la web), «Director of Culture» (la web de staff dice
      «Director of Cultural Development & Recruitment Agent») y la frase de
      que el lema «lo aprendí en Clemson».
- [ ] La cita de la carta 3 es de Adam, recortada de la que publica la web
      (`trials.ts`, `lundegard.quote`).

## Datos que confirmar con el equipo del camp (VERIFY)
Lo que no está en la web ni en la base de Operaciones. Si algo no es cierto,
se cambia o se quita.

- [ ] **Carta 2:** la primera sesión es por la mañana temprano, «antes del
      calor».
- [ ] **Carta 3:** «hacia el cuarto o quinto día casi todos se chocan con un
      muro» (lo dirá mejor un entrenador del camp, con un ejemplo real).
- [ ] **Carta 4:** «se entrena en inglés» (coaching works in English).
- [ ] **Carta 4:** «muchos jugadores del camp vuelven a casa y siguen con el
      instituto».
- [ ] **¿Camp mixto?** La carta 1 dice «your son or daughter» y las demás
      «your player». Si es solo masculino, se cambia.

## Datos ya comprobados (9 dic 2026)
- Whit Schatz: gap year, capitán del Eture FC, San Diego State (D-I, 24/25),
  Fairleigh Dickinson (D-I, en plantilla). Base de Operaciones y web.
- Yordan Torres: gap year, La Salle University (D-I). Base de Operaciones.
- Que Whit, Yordan y Hussein pasaron por el ID Summer Camp: lo confirma
  Marketing (la base de datos solo registra el gap year).
- Fechas, ampliación, grados, todo incluido, aeropuertos: página del camp.
- Isaac Rosenthal: dos veranos en el camp, gap year, Northwestern (NCAA D-I).
  Base de Operaciones y landing `/lp/summer-camp`.
- Hussein Abdulaziz: camp, gap year, Tyler Junior College (JUCO, Texas).
  Base de Operaciones; su vídeo está en `/lp/summer-camp`.
- El enlace al catálogo (`#catalog`) existe en la página del camp.
- «Más de 700 jugadores colocados desde 2015»: 729 personas, 790 operaciones.

## Aviso: el pie de baja sale en español
Eture Mailer añade solo, al final de cada correo, «Recibes este correo
porque… / Darse de baja» (`buildUnsubscribeFooter` en `src/lib/tracking.ts`).
A una familia de EE. UU. le llegará en español. Hace falta un ajuste en la
plataforma (idioma por campaña o por remitente) antes de enviar en inglés.
