# Changelog

Historial de **Media Watch**. La versión que se numera es la de la app Android;
el servidor, la web y la tele se despliegan a la vez y no llevan número propio.

Cada sección `## <versión> — <fecha>` es la que muestra la app la primera vez que
se abre esa versión. Al escribir una versión nueva, mantener ese formato: la app
lee las líneas que empiezan por `- ` dentro de la sección de su `versionName`.

Solo se escribe lo que sale de un commit o del dosier. Las versiones sin registro
(3.3–3.6, 3.9–3.12, 3.15–3.16, 3.18–3.21 y 3.24) no tienen sección: ningún commit
ni el dosier dice qué traían. Los commits que caen entre dos versiones se recogen
al final, en bloques por intervalo, sin asignarlos a un número.

## 5.11 — 01/01/2027

- Botón «Calidad» en la ficha, junto a Audio y Subtítulos: original, 4K, 1080p, 720p o 480p con más o menos peso, solo para ese título. Solo salen las que aligeran algo.
- Al enviar a un aparato por DLNA ya se ven los subtítulos que elijas, y se pueden cambiar o quitar desde el mando. El servidor los dibuja sobre la imagen.

## 5.10 — 01/01/2027

- Si un decodificador o una tele no puede con lo que se le envía, la app prueba sola otras formas de mandárselo.

## 5.9 — 01/01/2027

- Los decodificadores y teles con DLNA también salen si el móvil tiene una VPN encendida.

## 5.8 — 01/01/2027

- Nuevo: enviar películas y series a decodificadores y teles con DLNA, desde el mismo botón del Chromecast. Con pausa, saltos, volumen, idioma y progreso guardado. El móvil hace de puente: tiene que seguir en la misma wifi.

## 5.7 — 25/12/2026

- En la tele, los menús ya no salen cortados: la fila en la que estás se ve entera, con su título y su año.
- En las bibliotecas, el orden (A–Z, Recientes, Año…) ya no pisa el número de títulos ni se parte en dos líneas.
- El menú lateral de la tele ya no deja entradas a medias.
- Al saltar en un vídeo, la rueda de carga es más ligera y no entretiene al aparato mientras lo abre.

## 5.6 — 25/12/2026

- Cuando el servidor tiene que convertir un vídeo 4K, lo manda a la resolución de tu pantalla: se ve igual, empieza antes y deja sitio a los demás. Lo que tu aparato lee tal cual sigue yendo original.
- Si el servidor está ocupado convirtiendo para otros, la app lo dice en vez de culpar al aparato.

## 5.5 — 25/12/2026

- Tele sin HDR: las películas en HDR llegan ya pasadas a color normal, a la resolución de tu pantalla y con más calidad, con menos bandas en las escenas oscuras. Lo que no es HDR va original, también en 4K y AV1.
- Google TV y Fire TV: mantén pulsado OK en un capítulo para marcarlo como visto o no visto.
- Al quitar «vista» de una película, empieza de cero: antes seguía ofreciendo «Reanudar» donde se quedó.
- Google TV y Fire TV: los controles del vídeo se repintan menos, y el informe técnico dice cuánto tarda en salir la imagen y si hay parones.

## 5.4 — 25/12/2026

- Tele: en «¿Quién está viendo?» caben todos los perfiles. Son más pequeños, van en filas de seis y, si hay muchos, la pantalla baja con el mando. Antes, a partir del séptimo no se veían.
- Tele: un candado señala los perfiles que piden PIN, y el del administrador lleva su marca.
- Fire TV: al actualizar, la app dice dónde se da el permiso para instalar en los aparatos de Amazon.

## 5.3 — 25/12/2026

- Google TV: el libreto de la carátula en 3D empieza por el título y el año, sin el nombre antiguo.
- Google TV: el informe técnico dice cómo de fluida va cada pantalla y se envía al salir de la app, aunque la visita sea corta.

## 5.2 — 25/12/2026

- Google TV: mucho más fluida al recorrer la portada y las fichas, pensada para un Chromecast.
- Google TV: al abrirla, el mando empieza en el primer cartel en vez de abrir el menú.
- Google TV: en la ficha, los botones van pegados a la sinopsis, sin el hueco de antes. La sinopsis sale en tres o cuatro líneas; subiendo a ella, OK la abre entera.
- Google TV: la carátula en 3D de la ficha ya no sale metida en un recuadro.
- Google TV: «Instalar» funciona desde la propia app. La primera vez pide permiso y sigue sola al volver; al acabar, la app se cierra y hay que abrirla de nuevo.
- Google TV: «Optimizar la app» en Ajustes, si se instaló a mano y Android no la ha preparado para el aparato.
- Google TV: avisa de una versión nueva también al volver a la app, no solo al abrirla.
- Móvil: en la carátula en 3D, el icono de enviar a la tele ya no tapa el aspa de cerrar.

## 5.1 — 24/12/2026

- Google TV: ir adelante y atrás ya no se atasca. Las pulsaciones seguidas se juntan en un solo salto, con la miniatura de adónde vas; OK salta sin esperar.
- Google TV: con ▲ se llega a los iconos de arriba (capítulos y opciones), y Atrás cierra cada panel a la primera. El icono de enviar a otra tele ya no sale en la propia tele.
- Google TV: Ajustes con muchas más opciones para cualquier perfil: actualizar la app, calidad, sonido, tamaño de pantalla, velocidad con el servidor y vaciar imágenes guardadas.
- Google TV: «Mi historial» en el menú, con tus cifras, lo más visto y lo último que has visto.
- Google TV: se ve siempre en la calidad que elijas, original de fábrica. Si la conexión no llega y hay cortes, avisa; en Ajustes puedes pedir que baje sola.
- Google TV: datos sobre el vídeo, para saber si va original o convertido y a qué velocidad llega.
- Google TV: menús más fluidos, y al volver de una ficha sigues en la misma película.
- Las fotos de los capítulos ya se ven, también en móvil y tablet.
- Si algo falla a media película, sigue por donde iba en vez de volver al principio, también en móvil y tablet.

## 5.0 — 23/12/2026

- La imagen de cada película llega hasta el borde de arriba, y la ficha toma el color de su cartel. Al tocar un cartel, crece hasta convertirse en la ficha.
- Barra de navegación abajo: Inicio, Buscar, Descargas y Mi lista a un toque.
- Se adapta al aparato: en tablet, menú fijo y ficha a dos columnas; con el móvil de lado, navegación en columna; en aparatos con poca memoria, menos adornos e imágenes más ligeras.
- En una serie, el botón grande reproduce el episodio que te toca.
- En el reproductor: brillo deslizando por la izquierda, volumen por la derecha, pellizcar para llenar la pantalla y mantener pulsado para ir al doble.
- Velocidad, temporizador de apagado, modo noche y realzar voces, en las opciones del reproductor.
- La app abre con la última portada mientras llega la de hoy, también sin conexión.
- Los vídeos descargados siguen por donde los dejaste, y lo que ves sin conexión se apunta en tu cuenta al volver la red.
- Opcional, en Ajustes: al acabar un episodio descargado, baja el siguiente y borra del móvil el que ya has visto.
- Las descargas en marcha se ven con su porcentaje y se pueden cancelar.
- Aviso cuando llega un episodio de una serie que estás viendo, y «Continuar viendo» como widget para la pantalla de inicio.
- Entrar con la huella en vez del PIN, si quieres.
- Ya se puede descargar «Alien³» teniendo «Aliens»: la app los confundía cuando un título contenía al otro.
- Los vídeos descargados con Dolby o DTS suenan también en móviles sin Dolby, y si el aparato lo tiene, se usa el suyo. Si algo no suena, se apaga en Opciones, «Dolby y DTS del aparato».
- La hora y la batería se ven siempre: con el móvil en modo claro salían en negro sobre negro.
- Gasta menos batería y pesa menos.

## 4.7 — 22/12/2026

- Para actualizar: pulsa Instalar. Si se abre una página web, descarga el primer botón, «Descargar Media Watch», y abre el fichero.
- Si dejas una actualización para más tarde, la app vuelve a avisar a los tres días en vez de no recordarlo nunca.
- En tablets y móviles con poca memoria, el vídeo reserva menos para que Android no cierre la app.

## 4.6 — 16/12/2026

- Los extras se ven en el mismo reproductor que las películas: con sus pistas de audio y subtítulos, calidad y Chromecast.
- Cada extra recuerda por dónde lo dejaste y sigue desde ahí en cualquier aparato. La ficha enseña una barra en los que tienes a medias.
- Los extras que el aparato no sabe leer se convierten en vez de dar error.
- Los subtítulos en español se recuerdan: al salir se guardaba «sin subtítulos» aunque los llevaras puestos.

## 4.5 — 14/12/2026

- En un móvil o tablet con pantalla HDR, una película HDR que haya que convertir (por ejemplo, con la calidad limitada fuera de casa) conserva el HDR en vez de verse con los colores apagados.

## 4.4 — 11/12/2026

- Cambiar el idioma del audio ya no reinicia la película: se queda en el mismo punto.

## 4.3 — 09/12/2026

- Los vídeos en AV1 solo se envían tal cual a los aparatos que lo descodifican; en el resto se recodifican y se ven en vez de quedarse en negro.

## 4.2 — 07/12/2026

- Al terminar una película de una saga se ofrece la siguiente: en los créditos y en un panel al final. No arranca sola.

## 4.1 — 03/12/2026

- Mi historial: las cifras van centradas y con una letra redondeada.
- Nuevo desplegable «Lo más visto»: cuántas veces has visto cada película o serie, de más a menos.

## 4.0 — 03/12/2026

- Nuevo «Mi historial» en Opciones: lo que has visto, cuántas películas, series y episodios, y curiosidades (tu género favorito, tu mayor maratón, cuándo ves más y tu mejor racha de días).
- «Quién está viendo» (administrador): cada persona sale una sola vez, con sus aparatos debajo en un desplegable, en vez de repetirse por cada móvil, tele o navegador.
- Chromecast: al acabar un episodio pasa solo al siguiente, y hay un botón «Saltar / siguiente» en la pantalla de control (salta la intro, el resumen o los créditos; en una serie, pone el siguiente episodio).
- Chromecast: se guarda el subtítulo que de verdad tienes puesto y la posición exacta al cortar la emisión.
- Chromecast en calidad «Original»: manda la película tal cual, sin recodificar (4K y HDR en los Chromecast que lo admiten, 1080p en el Chromecast HD). Si ese Chromecast no puede con ella, sigue solo en la versión recodificada desde el mismo punto.
- El botón «En la tele» pasa a llamarse «App de la tele»: manda a la app MediaWatch de la Samsung, no es Chromecast (para eso, el icono de Cast de arriba).

## 3.99 — 03/12/2026

Solo se publicó en GitHub y nunca se ofreció en la página de instalación: todo lo que traía va en la 4.0, junto con el envío del original al Chromecast.

## 3.98 — 23/11/2026

- Chromecast: envía con la calidad que elijas (en Ajustes o en el menú «Calidad» del reproductor). Antes siempre iba a la más alta y, desde fuera de casa, se quedaba cargando y se paraba. Si se corta, baja la calidad.
- Sin conexión, el reproductor deja de preguntar al servidor cada 5 segundos: espera cada vez más, hasta 2 minutos. Ahorra batería viendo descargas.

## 3.97 — 21/11/2026

- Ficha en Android TV rehecha para el mando: el estuche Blu-ray ya no flota sobre los episodios (va en la cabecera y se desplaza con ella), la sinopsis se ve casi entera, salen las productoras y el reparto, y la ficha ya no se abre desplazada.
- Nueva pantalla de Ajustes en Android TV (idioma de audio, modo maratón, música de cabecera e informes técnicos).
- El fondo de la portada ya no se cuela, como un trozo brillante, bajo el menú lateral cerrado.

## 3.96 — 21/11/2026

- El menú lateral de Android TV se desplaza con el mando: con muchas bibliotecas las últimas entradas (Favoritas, Ver más tarde, Cambiar de perfil) quedaban fuera de pantalla y no se podía llegar a ellas.

## 3.95 — 09/11/2026

- Marcar tramos ya no deja guardar una marca imposible: avisa si falta el segundo, si cae más allá del final de la película o si el fin de los créditos va antes que su inicio. Antes se guardaba en silencio un tramo sin sentido.
- «Marcar escena post-créditos» solo aparece en películas. En los episodios de serie no llegaba a guardarse nunca.
- Los créditos dejan de adivinarse en los cortos: marcar el último capítulo como créditos se comía el desenlace en películas de media hora.
- La detección de créditos vuelve a ser tres veces más rápida sin perder aciertos, y se corrigen los títulos a los que el botón de saltar aparecía dos minutos tarde.

## 3.94 — 09/11/2026

- Premios en la ficha (Óscar, Emmy, nominaciones…), traídos de OMDb y traducidos al español, en móvil y en la tele de Android; también en la web y en la app de Samsung.
- Logos de productoras en la web: ya no se montan sobre el texto y los iconos, con dos por fila como máximo.
- El Asistente del scraper (web) aplica también lo hallado en OMDb o TheTVDB, enlazándolo con TMDb.

## 3.93 — 07/11/2026

- Lista «Ver más tarde» (Watchlist) completa en Web, TV y Android: botón directo desde ficha y nuevo acceso dedicado en el menú lateral.
- Temporizador de apagado (sleep timer) en el reproductor de la tele con opciones de apagado a 15, 30, 45, 60, 90 minutos o al finalizar el vídeo.
- Siguiente episodio premium en la tele: tarjeta animada sin tirones (reproducción a 60 fps continuos sin redimensionar la capa AVPlay de hardware).
- 34 logos de productoras actualizados a color real (20th Century Fox, Paramount, Disney, Columbia, DreamWorks, Orion, Bad Robot, etc.) y maquetación corregida en fila horizontal sin amontonamiento vertical.
- Marcado rápido de tramos desde el reproductor (para el administrador): inicio y fin de cabecera en series, inicio y fin de créditos, escena post-créditos o borrar marcas guardadas.

## 3.92 — 04/11/2026

- La sintonía de la ficha viene apagada en todas las aplicaciones. Quien la quiera puede activarla en Ajustes.
- Los logos de productora conservan su color en vez de salir lavados, y 39 que no tenían color lo recuperan con una versión nueva.

## 3.91 — 03/11/2026

- 26 logos de productora que no tenían color en la fuente (Paramount, Miramax, TOHO, Samuel Goldwyn Films...) se sustituyeron por su versión real en color, en vez del tono dorado genérico.

## 3.90 — 03/11/2026

- Lo que se añade a los discos entra solo en la biblioteca, sin pulsar nada: antes había que esperar a la pasada de las 02:00 o darle a «Actualizar biblioteca». Tarda un minuto y medio desde que acaba de copiarse, no toca el disco mientras alguien está viendo algo, y una tanda entera de descargas se resuelve de una pasada.
- Lo recién añadido ya se ve sin cerrar la aplicación: al volver a ella se comprueba si la biblioteca ha cambiado y se recarga solo si hace falta. Antes la portada seguía igual hasta cerrarla del todo, incluso justo después de un escaneo que decía «Nuevos: Tal».
- En la tele, actualizar la biblioteca a mano también refresca la portada al volver.

## 3.89 — 03/11/2026

- Las series muy largas (Los Simpson) se pueden marcar para que la ficha enseñe los episodios directamente, sin pedir primero la temporada.
- Los logos de productora que mezclaban un dibujo ya legible con una silueta negra de adorno (Gracie Films, NBC, Warner Bros. Feature Animation...) salían lavados o descoloridos; ahora se sirven con sus colores reales.

## 3.88 — 02/11/2026

- Si un extra no se puede reproducir en este aparato (por ejemplo, vídeo HEVC de 10 bits en un móvil que no lo decodifica), se avisa en pantalla en vez de quedarse en negro.

## 3.87 — 29/10/2026

- Al terminar «Actualizar biblioteca» dice cuántos títulos y ficheros han entrado y salido, y cuáles.
- Los logos de estudio que son una caja (Crystal Lake, Platinum Dunes, Canal+…) se ven con sus colores; antes salían como un bloque claro o dorado donde no se leía el nombre.

## 3.86 — 29/10/2026

- Caja de coleccionista: sin «TVWATCH ARCHIVE», con el año junto al título; reparto, género y estudio en dos líneas si hace falta; el audio con Atmos aparece primero y los subtítulos van del mismo color. Chips más bajos y más aire sobre la pestaña de abajo.
- Los extras se ven a pantalla completa y en horizontal, como la película.
- Si falla la carga de los extras al abrir una ficha, se reintenta sola (antes el botón «Extras» podía no salir).

## 3.85 — 28/10/2026

- «Instalar» en el aviso de versión nueva descarga la versión y abre el instalador desde la propia app, también en Google TV, que no tiene navegador. La primera vez Android pide permitir instalar desde Media Watch.
- El texto que se manda a la tele desde el mando ya no falla si lleva una barra invertida o un salto de línea. Con la tele actualizada, las teclas del mando llegan al momento y ya no se pierde ninguna al pulsar seguido.
- En la ficha, «Producida por» va centrado y los logos de los estudios uno al lado de otro a todo el ancho, también sin el estuche 3D.
- El estuche 3D de la ficha sube hasta la altura del título, sin dejar hueco a su lado.
- La app ocupa la mitad: de 16,5 a 7,5 MB.

## 3.84 — 28/10/2026

- «Actualizar biblioteca» enseña por dónde va el escaneo («Escaneando Películas: 340 de 1400») y avisa al terminar con cuántos títulos ha visto; también si lo lanzó otro aparato.
- «Quién está viendo» permite cerrar la sesión de un aparato (tendrá que volver a entrar con el PIN), marca cuál es el tuyo y en Ajustes dice cuántos aparatos reproducen ahora.

## 3.83 — 28/10/2026

- Los administradores tienen en Ajustes «Quién está viendo»: qué ve cada aparato, por dónde va, si el servidor lo transcodifica, y pueden mandarle un mensaje o parar lo que ve.
- Nueva opción «Actualizar biblioteca» en Ajustes para administradores: escanea toda la biblioteca o solo una carpeta, sin tener que ir a la web.

## 3.82 — 26/10/2026

- Los administradores pueden editar los datos de una película desde su ficha (Editar → Editar datos): título, sinopsis, géneros, saga, año, estudio y más. El escáner respeta lo que cambies y se puede deshacer.
- Las películas de una misma saga salen juntas y por año de estreno en las listas ordenadas por título (Alien, Aliens, Alien³…).
- La duración de cada película sale de su fichero (El Conjuro dejó de poner 3h 43m).

## 3.81 — 26/10/2026

- Las carátulas, fondos, logos y discos se actualizan al momento cuando se cambian desde el editor de metadatos (antes se seguía viendo la imagen vieja hasta un mes).
- Los logos de estudio salen sin el margen vacío que traían muchos de ellos.
- En las bibliotecas de series ya funciona el filtro de calidad, y «solo no vistos» deja las series a medias.

## 3.80 — 22/10/2026

- Calidad original fuera de casa: añadida la opción «Original» al selector de calidad fuera de casa (datos móviles) en los ajustes, permitiendo reproducción directa sin límite de bitrate o recodificación forzada a 1080p.

## 3.79 — 22/10/2026

- Bibliotecas con pestañas «Recomendado» y «Biblioteca»: al estilo Plex en Android y Google TV / Android TV, con filas de continuar viendo en esa biblioteca, añadido recientemente y mejor valoradas.
- Rejilla adaptativa perfeccionada: ajuste del tamaño mínimo de carátulas a 100 dp para garantizar 3 columnas en móviles con fuentes o pantallas aumentadas (como Pixel) sin agrandar excesivamente los pósteres.
- Estuche 3D interactivo con discart activado por defecto en la ficha.

## 3.78 — 22/10/2026

- Sincronización labial en transcodificación: resuelto el desfase de casi 3 segundos de audio al pausar, reanudar o avanzar en vídeos transcodificados por hardware.
- Arranque instantáneo: eliminada la predescarga en paralelo de todas las pistas de subtítulos incrustadas al iniciar o buscar, evitando colas de extracción en el servidor y pantallas de carga prolongadas.

## 3.77 — 22/10/2026

- Compatibilidad en tabletas: los vídeos en HEVC de 10 bits se recodifican automáticamente por hardware en aparatos sin decodificador para 10 bits, evitando tirones y desincronización de audio tras pausar o saltar.
- Rendimiento y estabilidad: activado `largeHeap` para blindar la memoria frente a recolecciones de basura en tabletas y dispositivos con 2–3 GB de RAM durante el búfer de reproducción.
- Detección precisa de hardware: ignorados los decodificadores software del sistema para HEVC, VP9 y AV1, garantizando que el servidor transcodifique cuando el chip no tiene aceleración física.

## 3.76 — 21/10/2026

- Edición coleccionista: el disco ya no gira sin parar; da un giro corto al abrir la caja y se queda recto, en su sitio.
- Fichas y caja coleccionista: el audio sale con su nombre limpio («Dolby Digital Plus Atmos 5.1», «Dolby TrueHD Atmos 7.1», «DTS-HD Master Audio»…) en lugar del identificador interno, y sin repetir pistas iguales.

## 3.75 — 21/10/2026

- Series con especiales: la ficha se abre siempre en la Temporada 1 (antes podía abrirse en los especiales). La pestaña «★ Especiales» sigue saliendo la primera, ahora destacada en ámbar y con un aro fino.

## 3.74 — 19/10/2026

- Administradores: nuevo botón «Reiniciar el servidor con aviso» en Ajustes. Avisa a todos los aparatos («Mantenimiento en curso, volvemos en un minuto») y lo reinicia, ahora o cuando nadie esté viendo nada, sin tener que estar delante del ordenador. Se puede cancelar.
- Ficha: salen los logos de todos los estudios, de dos en dos y con «Producida por», no solo el primero.

## 3.73 — 19/10/2026

- Logo del estudio en la ficha: los que son negros (EON, United Artists, Columbia…) ya no se pierden sobre el fondo oscuro; los de color se ven con su color. Además, los logos tienen ahora más resolución.
- En tablet, el botón «Reproducir» ya no ocupa todo el ancho de la pantalla.

## 3.72 — 19/10/2026

- La 3.71 se cerraba al abrir cualquier ficha (Android rechazaba el código del reproductor tal como salía compilado). Corregido: trae todo lo de la 3.71 (el progreso vuelve a guardarse, modo maratón y reloj al encadenar episodios).

## 3.71 — 19/10/2026

- Reproductor: la app vuelve a guardar por dónde vas. Desde el 11/10 el progreso no llegaba al servidor (ni el «Continuar viendo», ni el «visto» al acabar un episodio); ahora se guarda cada 15 s, al salir y al pasar al siguiente.
- Modo maratón de vuelta: al encadenar episodios de una serie salta solo la cabecera y el resumen. Ya no salta nada al abrir un episodio a mano ni al reanudar. Se activa y desactiva en Ajustes.
- Al pasar al siguiente episodio, el tiempo de la barra empezaba con el del episodio anterior. Corregido.

## 3.70 — 19/10/2026

- Edición coleccionista 3D (móvil y Google TV): el disco ya no se ve girar con la caja cerrada. Se queda quieto mientras la tapa lo cubre y se asienta cuando la tapa pasa de la mitad.
- Edición coleccionista 3D: la tapa se abre más despacio y con un pequeño rebote al final, y la inclinación con el dedo o el mando es más suave.
- Edición coleccionista 3D: abierta ya no está quieta. La caja flota y el disco gira despacio bajo un reflejo fijo.

## 3.69 — 18/10/2026

- Logos de estudio en alta resolución: presencia del logotipo oficial de la productora optimizado bajo la carátula y en el libreto interior.
- Edición coleccionista 3D: libreto interior con eslogan oficial de la obra, ficha ampliada a 6 actores y estudio de producción.
- Transición fluida y aviso de edad: sincronización de metadatos de clasificación por edades y motivos de calificación.

## 3.68 — 18/10/2026

- Eliminación de saltos forzados de cabecera: las cabeceras se ofrecen ahora siempre de forma opcional mediante el botón interactivo sin saltos automáticos no deseados.
- Arreglo de arranques y reanudación: umbral mínimo de 45 segundos para reanudar el progreso, evitando cortes prematuros al iniciar reproducción.

## 3.67 — 17/10/2026

- Marcas de capítulos en la barra de reproducción: división visual de alta visibilidad para identificar cada escena en la línea de tiempo.
- Enriquecimiento automático de capítulos para películas: soporte para esquemas con nombres reales de escenas desde ChapterDB.
- Acceso directo a capítulos en Smart TV: pulsar abajo desde los controles del reproductor abre directamente el selector de capítulos con miniaturas.

## 3.66 — 17/10/2026

- Historial de versiones: acceso al registro completo de cambios y novedades de la aplicación desde Ajustes.
- Buscador mejorado: películas y series se muestran siempre en primer lugar, personas a continuación y frases al pie, con tolerancia a búsquedas inexactas y erratas.

## 3.65 — 17/10/2026

- Marcado de episodios vistos: al encadenar automáticamente con el siguiente episodio, se preserva el estado de visto si el metraje superaba el 88 % de la duración.
- Pantalla completa y controles táctiles en web móvil: soporte de pantalla completa en iOS Safari (WebKit) y alternancia de controles con toque en pantalla sin pausar involuntariamente el vídeo.

## 3.64 — 17/10/2026

- Acciones directas por episodio en series: botones compactos para marcar visto/no visto, «En la tele» para enviar a la Smart TV y descarga local.
- Siguiente episodio estilo Netflix/Plex: tarjeta visual flotante con miniatura 16:9, cuenta atrás y salto instantáneo o descartar y seguir con los créditos.
- Seguridad en red: la aplicación confía exclusivamente en certificados del sistema operativo para conexiones remotas.
- Búsqueda de subtítulos: soporte para consultas prolongadas sin cierres prematuros de conexión.

## 3.63 — 16/10/2026

- Siguiente episodio estilo Netflix/Plex (Android, TV y Web): tarjeta visual flotante con miniatura 16:9 del siguiente episodio, cuenta atrás de 12 segundos y botones para ver ahora o descartar y seguir viendo los créditos.
- Marcadores de créditos desde capítulos: detección automática de créditos a partir de la estructura de capítulos de archivo (MKV/MP4) con nivel de confianza.
- Sincronización comunitaria con IntroDB y SkipDB: integración y afinado de tramos de introducción y créditos en series y películas.

## 3.62 — 16/10/2026

- Edición coleccionista 3D (móvil): con la caja cerrada se veía el disco en vez de la carátula, porque la tapa quedaba pintada detrás de la bandeja. Ahora la tapa va por delante y se ve girar al abrirla.
- Edición coleccionista 3D (móvil): el libreto decía «AUDIO: HEVC» (el códec de vídeo) cuando aún no estaba cargada la información de reproducción. Ahora sale el audio real del fichero, por ejemplo «TrueHD Atmos 7.1».
- Edición coleccionista 3D (Google TV): el visor se rehace con la misma apertura que el móvil —tapa de dos caras que gira sobre la bisagra, libreto con dirección, reparto, sinopsis y ficha técnica, disco que gira hasta pararse recto— y su tamaño sale de la pantalla (antes se salía por abajo a 1080p).
- Estuche de Google TV: el destello de la carátula se dibuja sin recomponer todo el estuche en cada fotograma.
- Buscar y bajar subtítulos de internet (administradores): esperan lo que espera el servidor (hasta 90 s y 2 min) en vez de darse por fallidos a los 25 s y no decir nada.
- Seguridad: la app solo confía en los certificados del sistema, no en los que instale el usuario.

## 3.61 — 16/10/2026

- Edición coleccionista 3D: apertura real tipo libro/bisagra con perspectiva física en 3D, sin deslizamiento plano.
- Libreto interior enriquecido y de alto contraste: texto nítido y legible con dirección, reparto completo, sinopsis, badges técnicos (resolución, HDR, códec) y detalle real de pistas de audio y subtítulos.
- Estuche en cabecera: carátula 3D integrada junto al año, calificación y datos técnicos para acceso inmediato.

## 3.60 — 16/10/2026

- Edición coleccionista 3D: efecto cinemático con acercamiento y apertura real de la caja desde cerrada hasta abierta, con el disco girando en el interior hasta pararse recto.
- Pantalla completa y apaisado: tamaño reactivo que aprovecha al máximo la pantalla en vertical y en modo apaisado / horizontal.

## 3.59 — 15/10/2026

- Edición coleccionista 3D: nueva transición animada de apertura de caja. Con un clic se despliega la portada en 3D mientras el disco gira desacelerando elásticamente hasta clavarse en 0°, mostrando el libreto interior con ficha técnica y libreto físico.
- Ficha: estuche 3D reubicado en la cabecera superior junto a los datos técnicos para mayor visibilidad sin tener que bajar.

## 3.58 — 15/10/2026

- Reproductor: botón «Saltar resumen» para el «Anteriormente en…» del principio de los episodios (en las series donde se ha detectado). En modo maratón se salta solo, como la cabecera.
- Cuando algo no se puede reproducir (por ejemplo, se ha acabado el tiempo de hoy de un perfil, o el título no está disponible para ese perfil), la app dice el motivo en vez de «El servidor respondió 403».

## 3.57 — 15/10/2026

- Reproductor: imagen sobre imagen. Al salir de la app con una película en marcha, sigue viéndose en una ventanita (Android 8 o más; en una tele no).
- Buscar y descargar subtítulos de internet es cosa del administrador: se guardan para todos los perfiles y gastan el cupo diario de descargas. Los demás perfiles ya no ven la opción.

## 3.56 — 13/10/2026

- Seguridad: la app ya no entra en la copia de seguridad automática de Android, así que la sesión iniciada no viaja a la nube ni se restaura en otro móvil. Al cambiar de móvil hay que volver a conectar y elegir perfil.

## 3.55 — 13/10/2026

- Reproductor: al abrir el ajuste de sincronía de subtítulos en vivo, la reproducción se pausa automáticamente y los controles se ocultan para ver la imagen limpia y aplicar el desfase en tiempo real.

## 3.54 — 12/10/2026

- Soporte multi-idioma (i18n): interfaz en inglés por defecto para nuevas instalaciones y selector directo entre inglés y español en Ajustes (Experiencia y Presentación). Las instalaciones existentes mantienen su idioma preferido.

## 3.53 — 12/10/2026

- Búsqueda y descarga directa de subtítulos desde la app y la tele: descarga online multifuente (SubSource y OpenSubtitles con comprobación de correlación cruzada contra el audio) y guardado automático en el servidor sin tocar la biblioteca en disco.
- Persistencia de desfase y sincronía de subtítulos: cualquier ajuste de retardo (±ms) se guarda en la base de datos del servidor y se reutiliza automáticamente en futuras reproducciones en Android, Google TV, Smart TV y Web.
- Corrección de navegación espacial D-pad en Smart TV: salto limpio y directo desde el último botón de acciones a la carátula 3D, y retorno directo a los botones de acción sin desviarse al reparto.

## 3.52 — 12/10/2026

- Estuche 3D y disco completamente recto a 0° en Android, Google TV, Smart TV y Web: orientación cuadrada y nivelada en todo momento para máxima legibilidad de títulos y personajes.
- Desplazamiento ampliado del disco: extracción holgada y destacada al lado de la carátula sin recortes ni colisiones.
- Visor «Edición Coleccionista» en móvil: Steelbook abierto interactivo con carátula, lomo bisagra, bandeja con disco completo, inclinación 3D táctil y especificaciones técnicas.

## 3.51 — 11/10/2026

- Estuche 3D interactivo en TV y Google TV: disco estático a 0° siempre derecho y legible (sin voltearse de cabeza) con destello holográfico iridiscente.
- Navegación espacial D-pad en Smart TV y Google TV: salto directo a la carátula 3D desde la fila de acciones con realce y deslizamiento dinámico.
- Visor «Edición Coleccionista» a pantalla completa: apertura inmersiva tipo Steelbook con carátula en alta definición, disco gigante en bandeja e inclinación 3D en tiempo real con las flechas del mando.

## 3.50 — 11/10/2026

- Estuche 3D interactivo coleccionista: escaparate 3D de alta definición, rotación táctil libre en tiempo real, disco extraíble holgado sin cortes en pantalla y distinción 4K UHD / Blu-ray.
- Borrado y edición de metadatos para administradores: botones dedicados de «Editar» y «Eliminar» (en rojo con diálogo de confirmación de seguridad) en Android, Google TV y Web.
- Paridad en Google TV: integración del estuche 3D panorámico en ficha y herramientas de administración directa.

## 3.49 — 11/10/2026

- Hora de fin en el reproductor: muestra la hora estimada a la que terminará la reproducción en tiempo real («Termina a las HH:MM»), recalculada al pausar o avanzar.
- Descarga automatizada de sintonías: soporte integrado de temas de cabecera musicales para títulos de la biblioteca (Plex CDN y ThemerrDB) guardados en servidor.

## 3.48 — 11/10/2026

- Modo Maratón: salto automático configurable de intros y cabeceras en series.
- Música de cabecera: reproducción ambiental sutil de la banda sonora al abrir la ficha de una película o serie (desactivable en Ajustes).
- Modos de audio dinámicos y capítulos visuales: selector en caliente en el reproductor (Normal, Modo noche y Realce de diálogos) junto a navegación por capítulos con miniaturas.
- Estuche 3D interactivo: visualización de la caja física en 3D con disco extraíble (4K UHD, Blu-ray, DVD) animado según el formato original del título.
- Mando virtual para Smart TV: control remoto interactivo con cruceta direccional y envío de texto directo desde la app Android a la tele del salón.
- Búsqueda por diálogo: localización de películas y episodios por frases exactas habladas en sus subtítulos con salto al segundo exacto.
- Desplazamiento en Héroe: navegación táctil fluida hacia delante y atrás en el carrusel de portada.

## 3.47 — 10/10/2026

- Sagas y colecciones completas en la ficha: carrusel interactivo con las películas de la misma saga (en orden cronológico) para saltar de una a otra al instante.
- Títulos similares: recomendaciones directas de películas y series relacionadas por género y temática debajo del reparto.
- Dirección interactiva: el nombre del director en la ficha ahora es pulsable para explorar directamente toda su filmografía en la biblioteca.
- Detección precisa de 4K y 1080p: soporte de resoluciones panorámicas/cinemascope (2.39:1 / 21:9) en las etiquetas técnicas de calidad.
- Disponible en móvil y en la interfaz adaptada para Google TV.

## 3.46 — 10/10/2026

- Respuesta táctil física (háptica): respuesta de vibración sutil al desenganchar y mover elementos al reordenar el menú.
- Mayor fluidez de scroll en bibliotecas grandes: claves fijas de memoria y disco en Coil para un reciclaje instantáneo de carátulas sin parpadeos.
- Acabado visual unificado: radio de esquinas a 14 dp en todas las carátulas (móvil y Google TV) con filete antirreflejo para títulos con fondos oscuros.

## 3.45 — 10/10/2026

- Título en español en la ficha: en películas con logotipo gráfico se muestra su título en español justo sobre el año y duración, tanto en móvil como en Google TV.
- Subtítulos en Cast más claros: la lista de pistas muestra el nombre descriptivo del subtítulo (p. ej. comentarios, forzados, versión) además del idioma para distinguirlos de un vistazo.

## 3.44 — 09/10/2026

- Cast: si le das al icono de Cast con la película ya en marcha en el móvil, ahora la manda a la tele desde donde va (antes conectaba y no enviaba nada).
- Cast: si la tele no acepta el vídeo, la app lo dice y deja el motivo en el informe técnico.

## 3.43 — 09/10/2026

- «Mis plataformas»: en Plataformas, la pestaña «＋ Plataformas» lista todas las que hay en España (Netflix, Disney+, HBO Max, SkyShowtime, Filmin…). Al pulsar una, se abre su aplicación; con «Conectar» marcas las que tienes contratadas y los títulos dirán «también en…» solo de las tuyas.

## 3.42 — 09/10/2026

- «Reanudar» ahora dice también cuánto falta de película, además de por dónde se quedó.

## 3.41 — 09/10/2026

- El destacado de la portada cambia con un fundido en vez de deslizarse: ya no se ven dos películas a medias con los textos cortados. También se cambia arrastrando de lado a lado.

## 3.40 — 09/10/2026

- Reordenar el menú: ahora se puede arrastrar una entrada varios puestos de una vez y por todo el menú (se desplaza solo al llegar al borde).
- El destacado de la portada: «Buscar» queda fijo y la imagen ya no se sale de su tarjeta al cambiar de destacado.

## 3.39 — 09/10/2026

- Reordenar el menú arrastrando: deja pulsada una entrada del menú lateral y arrástrala arriba o abajo; aparece un ojo en cada una para esconderla o mostrarla, y «Listo» sale. Ya no hay opción aparte en Ajustes.

## 3.38 — 09/10/2026

- Audio y subtítulos también en la ficha de las series: lo que elijas vale, por idioma, para todos sus episodios (en el reproductor y en Cast).
- Reordenar el menú (secciones y bibliotecas); el orden también vale para los atajos de la portada.

## 3.37 — 09/10/2026

- La ficha sigue el estilo de la app de la tele: solo «Reproducir» lleva texto; el resto son iconos con su nombre debajo.
- Audio y subtítulos se eligen desde la ficha antes de reproducir, y la elección pasa al reproductor y a Cast.
- El idioma de audio preferido (Ajustes → «Idioma de audio») ahora se aplica de verdad: por defecto, español si existe.
- Cast: nuevo botón de audio en el control ampliado, junto al de subtítulos.

## 3.36 — 08/10/2026
- Arreglo de un fallo que dejaba la portada en blanco y cerraba la app al entrar solo desde fuera de casa con el dominio.
- Si el servidor no responde, la portada lo dice con la dirección a la que intenta conectar y deja de esperar.
- Informes técnicos opcionales (Ajustes): la app envía al servidor errores y tiempos de conexión, sin contraseñas ni lo que ves, para poder arreglar fallos.

## 3.35 — 08/10/2026
- Selección limpia de subtítulos: desactivados por defecto; se eligen únicamente desde la ficha o en reproducción.
- Soporte completo para subtítulos PGS con OCR y subtítulos externos/internos sincronizados.

## 3.34 — 07/10/2026
- Robustez de red y peticiones: reintentos automáticos transparentes y recuperación ante microcortes o reinicios de servidor.
- Navegación espacial corregida en televisor: los desplazamientos arriba/abajo mantienen la alineación vertical sin saltos laterales.

## 3.33 — 07/10/2026
- Salto y rebobinado rápido en Google Cast: respuesta inmediata al avanzar o retroceder metraje en televisores.
- Historial ampliado de novedades: la ventana inicial muestra los cambios de las 3 últimas versiones por si se saltaron actualizaciones.

## 3.32 — 07/10/2026
- Corrección de Google Cast: autodetección estándar de segmentos HLS sin sobreescritura de formato en el cliente.
- Respaldo estéreo automático (AAC) en listas HLS con sonido 5.1 para receptores Cast web en televisores.

## 3.31 — 07/10/2026
- Interfaz adaptada a Google TV y Android TV con navegación completa por mando a distancia.
- Barra lateral cinemática desplegable con iconos vectoriales temáticos para cada biblioteca.
- Nuevos iconos vectoriales en Canvas y destacados dinámicos con zoom suave Ken Burns también en la app móvil.
- Compatibilidad con procesadores de 32 bits (armeabi-v7a) en televisores TCL y Android TV.
- Corrección de Google Cast a televisores: emisión segura por HTTPS y soporte de segmentos MPEG-TS.

## 3.30 — 07/10/2026
- Aviso de versión nueva al abrir la app, con sus novedades y un botón para instalarla.
- «Más tarde» no vuelve a avisar de esa versión, solo de la siguiente.

## 3.29 — 07/10/2026
- Botón «Tráiler» en la ficha: se abre en YouTube, en castellano si lo hay en buena calidad.
- Reseñas en castellano de SensaCine, de prensa y de espectadores, además de las de TMDb en inglés.
- Las críticas de prensa dicen quién las firma y dónde leerlas enteras.
- El PIN admite hasta 12 cifras y, en casa, entra solo al teclear la última.

## 3.28 — 06/10/2026
- El reproductor de descargas ya tiene controles: play/pausa, −10 y +30, y barra con el tiempo.
- Doble toque a los lados del vídeo en una descarga: salta 10 s atrás o adelante.
- Pistas de audio, subtítulos y tamaño de pantalla también al ver una descarga.

## 3.27 — 06/10/2026
- Subtítulos apagados por defecto en los tres clientes: se eligen a mano.
- El reproductor de descargas ya oculta el título a los 5 s y no oscurece la imagen.
- El nombre del fichero descargado se muestra limpio, sin guiones bajos ni perfil.

## 3.26 — 05/10/2026
- Doble toque a los lados del vídeo: salta 10 s atrás o adelante, con aviso en pantalla.

## 3.25 — 05/10/2026
- Descargas unificadas: se oculta la copia del servidor si ya está descargada en el móvil.
- Bloqueo de descargas duplicadas si el archivo ya existe en el dispositivo.
- Borrado automático de la copia temporal en el servidor tras descargar al teléfono.
- Modo sin conexión: reproduce las descargas guardadas en el móvil sin red.

## 3.23 — 05/10/2026
- Varias versiones de una misma película: se elige cuál ver.
- Perfiles infantiles.
- Salvapantallas infantil.
- Web adaptada a móviles y iOS.

## 3.22 — 05/10/2026
- Descargas configurables, con calidad al estilo Plex: Baja (360p), Móvil (480p), HD (720p), Full HD (1080p) u Original.
- Descargas en Android mediante DownloadManager.

## 3.17 — 30/09/2026
- Menú Plataformas: catálogo de Movistar+, Prime Video y Apple TV+.
- Enlace directo al título desde fuera de la app.
- Respaldo de datos en TMDb cuando falta información.

## 3.14 — 29/09/2026
- Extras de cada título, en los tres clientes.
- Los subtítulos dejan de quedarse en pantalla.

## 3.13 — 26/09/2026
- Encaje de vídeo en el reproductor.
- Reanudar la reproducción donde se dejó.
- Ficha rediseñada.

## 3.8 — 22/09/2026
- Los saltos en el reproductor ya no se atascan.
- Dolby (AC3, DD+), TrueHD y DTS se decodifican dentro de la app con el módulo nativo FFmpeg.

## 3.7 — 16/09/2026
- Pestaña Actividad para el administrador.
- PIN de seis cifras para los perfiles.
- Arte en forma de disco, fijo encima del título y de la barra.
- Escritura en vivo desde el móvil hacia la tele.

## 3.2 — 16/09/2026
- Primera versión nativa para Android (Kotlin y Compose): portada, bibliotecas,
  fichas, reproductor, búsqueda, favoritas y Chromecast.
- Recogido del dosier del proyecto; no hay commit con esa versión.

## Entre 3.8 y 3.13 (22/09 – 26/09, sin número propio)
- Subtítulos: comparación con los incrustados, desfase ajustable y reescritura de los externos desincronizados.
- Escaneo por lotes que no bloquea el servidor.
- Personas: biografía, IMDb y TVDB.
- Mantenimiento desde Ajustes: cachés, copia de seguridad y optimizar la base.
- Salvapantallas en la tele, en el menú y en pausa.
- Acceso desde fuera: se cierran las acciones destructivas y se valida el QR.
- Servidor: latido, peticiones en vuelo y cierre de flujos parados.

## Entre 3.14 y 3.17 (29/09 – 30/09, sin número propio)
- Títulos presentables para los vídeos sueltos.
- Géneros de IMDb en las cinco bibliotecas.

## Entre 3.17 y 3.22 (30/09, sin número propio)
- Rejilla de la tele con cabecera fija, más filas, abecedario continuo y más episodios.
- Episodios como cajas con miniatura y carátulas de la rejilla a 8 columnas.
- Carátulas de Seguir viendo más grandes (de 110x165 a 150x225).
- El escáner no pisa una duración medida ni la del .nfo.
- Créditos de películas: un fichero sin índice de saltos falla en 45 s, no en 20 min.
