# Campaña: Eture ID Summer Camp 2027 (newsletter)

Cinco cartas, una por semana, a familias de EE. UU. en inglés. Cada una sigue
el esquema «historia + lección + un enlace» (ver
[`docs/copywriting/guia-eture.md`](../../docs/copywriting/guia-eture.md)) y la
voz de marca de Eture
([`voz-marca-eture.md`](../../docs/copywriting/voz-marca-eture.md)): una frase
de marca por carta, nunca un montón de eslóganes.

| Carta | Frase de marca que lleva |
| --- | --- |
| 1 | *Identify potential. Build character. Produce talent.* (el camp es «identify», y nos conocemos los dos) |
| 2 | *Embrace the standard.* |
| 3 | *Made in Adversity* · *What do you want? What are you willing to do for it?* · *Not for everyone. Built for the committed.* |
| 4 | Reparto de responsabilidades (Eture / jugador / entrenador universitario decide) · *Talent gets you noticed. Character takes you further.* · *The result is what happens. The outcome is who you become.* |
| 5 | *Talent opens the conversation. Character decides the fit.* · *Your dream does not need a deadline. It needs a pathway.* · la pregunta de «dentro de veinte años» |

Pie de todas: *Eture Sports · Made in Adversity · We maximize who you are*.

- **Público:** padres y jugadores de 9.º, 10.º y 11.º grado de EE. UU.
- **Firma:** una persona en primera persona, con el equipo detrás
  (`[NOMBRE Y APELLIDO]`, `[Cargo]` en `emails.mjs`, pendiente de rellenar).
- **Urgencia:** solo la real: convocatoria única y aforo limitado. Sin
  descuentos ni cuentas atrás.
- **Producto:** VI edición, 28 de junio a 16 de julio de 2027, Vinaròs,
  ampliación opcional hasta el 30 de julio.

## Calendario y ángulo

| # | Semana | Asunto (A / B) | Ángulo (libro) | Botón |
| --- | --- | --- | --- | --- |
| 1 | 1 | He came back for a second summer / Why Isaac flew back to Spain | Caso real con nombre: Isaac, dos veranos en el camp, gap year, Northwestern (D-I). Presenta la serie y avisa: «si no te interesa, date de baja» | See the camp |
| 2 | 2 | A Tuesday in Vinaròs / What your player's day looks like in Spain | Hacer sentir, no describir: un día corriente, de la mañana a la noche | Request the catalog |
| 3 | 3 | Bad news first / What we leave out of the brochure | Enseñar los defectos (calor, cansancio, empezar de cero) y filtrar: para quién **no** es | Apply for the 2027 camp |
| 4 | 4 | Two players, same level / The questions parents ask us most | Carta Conroy (dos jugadores iguales, resultados distintos) + FAQ honestas para padres | Book a call |
| 5 | 5 | Is the camp for your player? / One honest answer | Anti-storytelling (cuatro preguntas, un «Yes.»), caso Hussein y cierre sin presión | Apply now |

Todas cierran con la **misma P. D.** (convocatoria única, aforo limitado,
enlace a la página). Es el ancla que se repite a propósito.

## Cómo montarla en Eture Mailer

1. `node campanas/id-summer-camp-2027/build.mjs` genera `html/` y `txt/`.
2. **Campaña** con el email 1 (pegar `html/01-isaac.html` en el editor),
   asunto A, lista de familias EE. UU.
3. **Secuencia de seguimiento** en esa campaña, cuatro pasos de **7 días** con
   condición «a todos», en el mismo hilo: emails 2 a 5.
   - Alternativa: emails 2 a 5 como campañas separadas, si preferís que cada
     uno llegue como correo nuevo (asunto propio y más visible en la bandeja).
     **Recomendado para una newsletter**, porque en hilo se pierden los
     asuntos 2 a 5.
4. Envío de prueba a vosotros mismos antes de cada carta (Gmail, iPhone y
   Outlook).
5. Asunto B: enviarlo a una parte de la lista si queréis comparar aperturas.
6. Quien se inscriba o reserve llamada: sacarlo de la lista antes de la
   siguiente carta (o al menos de la 5).

## Pendiente antes de enviar

Ver [`CHECKLIST.md`](CHECKLIST.md): datos que hay que confirmar con el equipo
del camp, firma y un aviso sobre el pie de baja.

---

## Las cartas en español (para revisar el contenido)

Traducción fiel de la versión inglesa, que es la que se envía.

### 1 · «Volvió un segundo verano»

> Hola, {{firstName}}:
>
> Casi todos los chavales van a un campus de verano una vez. Se llevan la
> camiseta, las fotos, unos cuantos amigos. Vuelven a casa y el campus se
> queda en recuerdo.
>
> Isaac Rosenthal vino a Vinaròs, en la costa española.
> **Y al verano siguiente, volvió.**
>
> No por la playa, aunque la playa está ahí. Volvió porque en esas tres
> semanas pasó algo de lo que quería más. Dos sesiones al día. Entrenadores
> españoles a los que les daba igual su ranking en su club, solo les
> importaba lo que hacía con el balón esa mañana.
>
> Tras su segundo verano, se quedó con nosotros un gap year en España. Hoy
> está en la plantilla de **Northwestern University. NCAA División I.**
>
> No te voy a decir que el camp le llevó hasta allí. Llegó él. Lo que le dio
> el camp fue el primer vistazo: a cómo se enseña el fútbol en España, a
> vivir fuera de casa, a lo que pide de verdad el siguiente nivel.
>
> En Eture describimos lo que hacemos con tres verbos: identificar el
> potencial, forjar el carácter, producir talento. El ID Summer Camp es el
> primero. Tres semanas en España para 9.º, 10.º y 11.º grado, en las que
> conocemos a tu hijo y él nos conoce a nosotros. **Ven a desarrollarte.
> Hazte identificar.**
>
> Una vez por semana, hasta que se complete el grupo, te escribiré sobre él:
> cómo es un día allí, lo duro que ningún folleto cuenta, lo que más nos
> preguntan los padres. Si no te interesa, el enlace para darte de baja está
> abajo, y tan amigos.
>
> *Botón: Ver el camp · Recuadro con las fechas de la edición 2027.*

### 2 · «Un martes en Vinaròs»

> La semana pasada te hablé de Isaac. Esta, en vez de contarte qué es el camp,
> te llevo por un día corriente.
>
> **Mañana.** La primera sesión empieza antes que el calor. Hierba de nivel
> profesional y un entrenador español. Nadie da vueltas al campo porque sí.
> Cada ejercicio lleva una pregunta dentro: ¿dónde está el espacio?, ¿quién
> está libre?, ¿qué pasa si das un toque más?
>
> Tu hijo oirá mucho la palabra **«pausa»**. Significa: frena, mira y luego
> juega. Es lo primero que enseña el fútbol español y lo último que aprenden
> casi todos los jugadores.
>
> **Mediodía.** Comida juntos. Luego las horas de más calor de un julio
> español, cuando todo el pueblo baja el ritmo. Nosotros también.
>
> **Tarde.** Clase de español con profesores locales: no un curso, una
> iniciación; lo justo para pedir comida, bromear con un compañero y entender
> lo que acaba de gritar el entrenador. Después, la segunda sesión.
>
> **Noche.** El mar. Vinaròs es un pueblo pesquero del Mediterráneo y a esa
> hora el grupo suele acabar junto al agua.
>
> Algunos días hay partido: amistosos internos y contra clubes de la zona.
> Todos se graban, así que vuelve a casa con vídeo suyo compitiendo en España,
> con el nombre de Eture. Y los días libres: Valencia, Barcelona y alrededores.
>
> Y vuelta a empezar. Tres semanas. Hacia la segunda, algo cambia: dejan de
> preguntar para qué sirve el ejercicio. Empiezan a verlo. Lo llamamos
> **embrace the standard**: no es castigo, es preparación. El siguiente nivel
> tiene un estándar y tres semanas bastan para notar cuál es.
>
> El horario completo, las instalaciones y el precio están en el catálogo.
>
> *Botón: Pedir el catálogo.*

### 3 · «Primero, las malas noticias»

> Todos los campus te enseñan las fotos del atardecer. Nosotros también las
> tenemos. Hoy te cuento la otra parte, porque te vas a enterar igual y
> prefiero que sea por mí.
>
> **Uno: hace calor.** Entrenamos esquivando el calor, bebemos, descansamos
> cuando descansa el pueblo. Pero va a sudar como nunca en un campo.
>
> **Dos: el entrenamiento es duro.** Dos sesiones al día, tres semanas. Hacia
> el cuarto día casi todos se chocan con un muro. Es normal. Lo interesante es
> lo que hacen el quinto.
>
> **Tres: aquí nadie sabe quién es.** En casa puede ser el capitán, el de los
> trofeos. En Vinaròs eso vuelve a cero. A algunos les incomoda. A la mayoría
> les descubre, por primera vez, lo que valen sin la fama.
>
> Nuestro lema es **Made in Adversity**. No es un eslogan para una camiseta.
> Es lo que pasa el quinto día.
>
> Así que, para quién **no** es este camp: para quien quiere unas vacaciones
> con balón; para la familia que busca una beca garantizada (nadie puede
> prometerla; si alguien lo hace, aléjate); para el jugador que solo viene
> porque se empeñan sus padres.
>
> Es para el de 9.º, 10.º u 11.º que quiere saber, de verdad, cuánto vale y qué
> le pide el siguiente paso. Y que está dispuesto a pasarlo incómodo tres
> semanas para averiguarlo.
>
> Si tu hijo lee por encima de tu hombro, dos preguntas para él, las mismas
> que hacemos en cada primera llamada: **¿Qué quieres? ¿Y qué estás dispuesto
> a hacer para conseguirlo?** Si las respuestas salen rápido, la solicitud
> lleva unos minutos. Rellénala bien: es lo primero que nuestro staff lee de
> él. No es para todos. Es para los comprometidos.
>
> *Botón: Inscribirse en el camp 2027.*

### 4 · «Dos jugadores, el mismo nivel»

> Imagina dos chavales de dieciséis años. Mismo club, misma posición, mismo
> nivel. Dos años después, uno está en la plantilla de una universidad. El
> otro sigue escribiendo a entrenadores que nunca contestan.
>
> ¿La diferencia? Casi nunca el talento. Hemos colocado a más de 700 jugadores
> en universidades de EE. UU. desde 2015, y los que lo consiguen suelen tener
> tres cosas: **vídeo con contexto**, **alguien creíble que los ha visto
> jugar** y **prueba de que saben vivir fuera de casa**. El camp le da una
> primera versión real de las tres.
>
> Y como sois vosotros quienes decidís, así se reparte el trabajo: **lo
> nuestro** es el entorno, el entrenamiento, el vídeo y, cuando el nivel está,
> ponerle delante de la gente adecuada. **Lo suyo** es ganarse ese nivel. **El
> entrenador universitario** decide a quién recluta. Nadie más, y nadie
> honesto os dirá otra cosa. El talento hace que te vean; el carácter te lleva
> más lejos.
>
> Preguntas de padres: ¿quién los cuida? (nuestro staff, todo el tiempo;
> alojamiento, transporte y seguro incluidos; recogida en Barcelona,
> Castellón o Valencia) · ¿necesita hablar español? (no; se entrena en inglés
> y hay clases de iniciación) · ¿habrá entrenadores universitarios mirando?
> (en el camp no, y no lo vamos a disfrazar: los ven cada febrero en el
> Showcase de Valencia) · ¿obliga al gap year? (no) · ¿y si luego cambia el
> objetivo deportivo? (vuelve con algo de español, amigos de otros estados y
> países, tres semanas viviendo fuera y una idea clara de lo que pide el
> siguiente nivel: el resultado es lo que pasa; el desenlace es en quién se
> convierte) · ¿cuánto cuesta? (en el catálogo; todo incluido).
>
> Si tu pregunta no está, lo más rápido es una llamada de quince minutos.
>
> *Botón: Reservar una llamada.*

### 5 · «¿Es para tu hijo?»

> Es la última carta sobre el camp de 2027, así que lo hago fácil.
>
> ¿Es para quien quiere unas vacaciones en España? No. ¿Para un senior que ya
> se ha comprometido con una universidad? Probablemente no. ¿Para la familia
> que quiere una beca prometida por escrito? No. ¿Para el jugador que quiere
> saber cuánto vale de verdad, lejos de casa, frente al fútbol español?
>
> Sí.
>
> El talento abre la conversación; el carácter decide el encaje. Por eso la
> solicitud pregunta por las dos cosas, y por eso funciona en los dos
> sentidos: nosotros elegimos jugadores y las familias nos eligen a nosotros.
>
> Hussein Abdulaziz era ese jugador. Vino al camp, se quedó un gap year y hoy
> juega en Tyler Junior College, en Texas. Lo cuenta él mejor que yo, en un
> vídeo corto.
>
> Su camino no terminó en el camp. Empezó allí.
>
> No te voy a mandar una cuenta atrás ni un «última oportunidad». El camp
> tiene un límite real: una sola convocatoria y un grupo pequeño; cuando se
> llena, se cierra hasta 2028. El sueño de tu hijo no tiene fecha límite.
> Necesita un camino, y este es un buen sitio para empezarlo.
>
> Una última pregunta, esta vez para él: dentro de veinte años, ¿prefieres
> preguntarte lo bueno que podrías haber sido, o saberlo? Si la respuesta es
> saberlo, inscríbete.
>
> *Botón: Inscribirse ya.*
