# TaxiVis Web: plan y avances

Versión web de TaxiVis **para uso interno**: corre en nuestro equipo, sin acceso
público ni cuentas. Vive en `web/`, en este repositorio. Cómo usarla y su API:
[web/README.md](web/README.md).

    web/run.sh      # y abrir http://127.0.0.1:8080

**Ahora:** la versión web cubre la app Qt (fases 1 a 8) y empezó TaxiVis++: pasos 1
a 12 hechos (el 7 sin eventos; el 11 probado con el modelo real, sin medir).
**Sigue:** medir el paso 11 con un banco de preguntas, y el paso 13.

## Decisiones

- Interfaz en tres partes, por función. Izquierda, la consulta (tiempo, regiones,
  filtros) y los interruptores de las capas: siempre está y cabe entera, sin
  scroll. Centro, los mapas, cada uno con su leyenda de colores y su serie
  temporal debajo. Derecha, los hallazgos del mapa activo: el resumen (viajes,
  comparación con lo usual, robustez) y pestañas para Unusual, Similar days, Flows,
  histograma y scatter; o, en su lugar, el historial del análisis. Se puede
  ocultar. Los controles son neutros; el color es solo para los datos. Nada
  aparece ni se mueve en la barra al activar una opción.
- Un paso del historial es una consulta (tiempo, regiones, filtros y con qué se
  compara), no un momento ni una vista: la misma consulta es el mismo paso, y las
  capas, el zoom y las gráficas solo se recuerdan con él.
- Una respuesta a "¿por qué?" es una consulta: una parte de la selección (unas
  horas, un barrio, un filtro) que se añade a la consulta con un clic y queda ahí
  para editarla. La herramienta dice dónde, cuándo y en qué viajes está la
  diferencia, y si el clima o un feriado la explican; no afirma causas que no
  están en los datos.
- Las preguntas en palabras las lee Claude por la API de Anthropic (decidido el
  2026-12-26). Sale de este equipo solo la pregunta, la consulta en pantalla por
  nombres de barrios y el vocabulario de los datos; nunca viajes, conteos ni
  coordenadas. El modelo devuelve una consulta, no una respuesta; la página la
  comprueba y la dibuja.
- Datos actuales (decidido el 2026-12-26): taxi amarillo y Uber/Lyft de octubre de
  2024 a marzo de 2025, tres meses antes y tres después de la tarifa de congestión,
  guardando 1 de cada 10 viajes. Esos datos solo dicen la zona de cada extremo del
  viaje: la herramienta trabaja por zona y no dibuja puntos, mapa de calor ni
  animación, que mostrarían una precisión que no existe.
- Mismo repositorio, rama `webapp`. Nada va a VIDA-NYU.
- Servidor en C++ sin Qt, que reutiliza `KdTrip.hpp`; cliente en TypeScript con
  React, MapLibre y deck.gl. El servidor filtra y agrega; el cliente dibuja.
- La app Qt es la referencia para lo que ella hace: las consultas originales deben
  dar los mismos resultados (tests `web_*_parity`). Desde el 2026-12-24 la web puede
  ir más allá de Qt: es herramienta y también base de un paper (TaxiVis++).
- Interfaz en inglés.
- Hora de Nueva York siempre, sin depender del equipo ni del navegador.

## Fase 1. Consulta básica ✅

- [x] Servidor: `GET /api/meta` y `POST /api/trips`
- [x] El servidor ya filtra por regiones y enlaces
- [x] Mapa de Manhattan con recogidas y destinos
- [x] Fechas, tamaño de paso, ◄ ► y Query
- [x] Límite de puntos por zoom, igual que en Qt, con "Show all"
- [x] Avisos: sin viajes, fechas inválidas, error del servidor
- [x] Script de arranque `web/run.sh`
- [x] Tests: API, comparación con Qt y navegador

## Fase 2. Regiones ✅

- [x] Dibujar rectángulo, polígono y trazo libre
- [x] Tipo de región: recogida, destino o cualquiera de los dos
- [x] Mover, borrar y ajustar los vértices
- [x] Enlazar dos regiones (origen → destino)
- [x] Agrupar y desagrupar, con un color por grupo
- [x] Tests: reglas de grupos y enlaces, y dibujo en el navegador

## Fase 3. Gráficas ✅

- [x] `POST /api/aggregate`, comparado con Qt
- [x] Serie temporal, con todos los atributos y Num Bins
- [x] Elegir un intervalo de tiempo arrastrando sobre la serie
- [x] Histograma
- [x] Scatter
- [x] Tests: `web_plot_parity` (comparación con los widgets de Qt) y navegador

## Fase 4. Explore y mapa de calor ✅

- [x] Mapa de calor
- [x] Explore: varios intervalos en paralelo con escala común
- [x] Selección recurrente (años, meses, días, horas)
- [x] Reproducir la figura 12 del paper (huracán Sandy)
- [x] Tests: `web_heat_parity` (píxeles iguales a los de Qt), API y navegador

## Fase 5. Resto de la herramienta ✅

- [x] Varios mapas enlazados (hasta tres)
- [x] Capa de barrios: viajes en cada uno
- [x] Filtros por atributo: arrastrar en el histograma o escribir los límites
- [x] Exportar CSV
- [x] Enlaces que guardan la vista

## Fase 6. Uso en el equipo

- [x] Decidido el 2026-12-24: por ahora solo se ejecuta localmente; el servidor
  escucha únicamente en este equipo. El código sí puede ser público: la rama
  `webapp` está en `origin`.
- [ ] Si más adelante se comparte en red: acceso restringido y límites por consulta

## Fase 7. Animación de viajes ✅

- [x] `POST /api/routes`: la ruta de cada viaje por las calles, comparada con Qt
- [x] Capa animada: cada taxi es un punto con su estela, del azul de la recogida al
  rojo del destino; los puntos fijos de los viajes se atenúan mientras tanto
- [x] Controles sobre el mapa: reproducir y pausar, tiempo, velocidad y estela
- [x] Tests: `web_route_parity`, API y navegador

## Fase 8. Lo que faltaba de Qt

- [x] Exploración de atributos: todas las series o todos los histogramas a la vez
- [x] Destinos por barrio: a dónde van los viajes del barrio señalado
- [x] Barrio como región, con doble clic
- [x] Escala relativa del mapa de calor
- [x] Ocultar el mapa base
- [x] Varios intervalos por atributo en los filtros
- [x] Atributo y escala vertical comunes entre mapas enlazados
- [ ] Campos extra de `data/extra_fields.txt` (inactivos también en Qt)

## TaxiVis++

Qué añadir si TaxiVis se diseñara hoy. Sale de un análisis de la literatura de
2013 a 2026, con 60 referencias comprobadas, y cinco más sobre cómo explicar el
resultado de una consulta, añadidas con el paso 10: [doc/taxivis-plus-literature.md](doc/taxivis-plus-literature.md).

**Idea:** conservar el modelo de consulta visual de 2013 y volver cada consulta una
pregunta comprobable: ¿comparado con qué?, ¿con cuánta certeza?, ¿resiste cambios
pequeños?, ¿qué lo explica? La máquina solo propone consultas editables en ese
mismo modelo, nunca respuestas sueltas.

Etapa 1. Números en los que se puede confiar
- [x] 1. Margen de error en conteos y gráficas; filtro por tipo de pago; propinas
  solo con tarjeta
- [x] 2. "Comparado con lo usual": el total, la serie y los barrios muestran la
  diferencia con días comparables. Falta en el mapa de calor y el histograma

Etapa 2. La herramienta dice dónde mirar
- [x] 3. Tabla interna de barrio por hora
- [x] 4. Lista de lugares y horas inusuales; un clic abre esa consulta
- [x] 5. "Días como este"
- [x] 6. Prueba de robustez: ¿el hallazgo se mantiene si muevo un poco la región o la hora?

Etapa 3. Explicar y contar lo encontrado
- [x] 7. Clima y feriados como selección de tiempo. Faltan los eventos, que no
  tienen una fuente única, y el clima por hora
- [x] 8. Matriz origen-destino junto al mapa
- [x] 9. Historial del análisis, con notas y exportable
- [x] 10. "¿Por qué bajó?": respuestas como consultas editables. Sin eventos ni
  causas externas más allá del clima y los feriados

Etapa 4. Abrir la herramienta
- [x] 11. Preguntar con palabras y recibir una consulta dibujada. Falta medir
  qué tan bien lee el modelo, con un banco de preguntas
- [x] 12. Datos actuales: Uber, Lyft y la tarifa de congestión de 2025. Seis meses,
  de octubre de 2024 a marzo de 2025, por zona
- [ ] 13. Tabla, teclado y exportar a notebook

Para el paper hará falta además un modo de estudio, con efectos plantados y
registro de interacción. No se hará: reescribir el motor, pronóstico con redes
profundas, un chat autónomo ni realidad virtual.

Por decidir: el índice del dataset grande tiene unos pocos viajes fuera de lugar
(20 de 21,9 millones al consultar de dos en dos semanas), así que una consulta de
pocas horas puede perder uno. Viene del índice original; se corrige
reconstruyéndolo con `build_kdtrip`. Afecta igual a Qt y a la web.

Por confirmar con el equipo original: cómo se hizo la muestra de 1 en 24 y por qué
falta 2010. Los márgenes de error suponen lo que muestran los datos: cada 24.º
viaje en orden de recogida.

## Fuera de la primera versión

Cuentas de usuario, subida de datos y publicación en Internet.

## Diferencias conocidas con Qt

- Los pasos de minutos y horas usan la hora de reloj. En los dos días al año con
  cambio de hora, un paso que lo cruza se aparta una hora de la app Qt.
- El tercer tipo de región se llama "Either": acepta viajes que empiezan **o**
  terminan dentro. Qt hace lo mismo, aunque su documentación diga "y".
- No se puede enlazar una región consigo misma ni repetir un enlace.
- Una flecha se selecciona solo cerca de su trazo; en Qt, también en su prolongación.
- Los vértices se ajustan al seleccionar la región (en Qt, con Option-clic), si
  tiene 40 o menos.
- En el scatter, la velocidad no se trunca a un número entero y se dibujan hasta
  20 000 puntos, repartidos; los ejes cubren todos los viajes.
- La serie dibuja cada valor en el centro de su intervalo; Qt, al inicio.
- 24 intervalos en la serie y 50 en el histograma al abrir (10 en Qt).
- La escala del mapa de calor va de "fewer" a "more", sin números: cada color suma
  los viajes de los lugares cercanos, y los números de la barra de Qt no son
  exactos. Con la escala relativa (tecla N en Qt) la barra termina en los viajes
  del punto más concurrido, como en Qt; no se usa en Explore.
- La leyenda va sobre cada mapa, arriba a la izquierda, con el conteo de viajes;
  en Qt la barra de color va sobre el mapa y el conteo no se muestra.
- Explore compara hasta 10 intervalos (12 en Qt), uno por color disponible. De
  una selección recurrente con más periodos muestra los 10 primeros y lo avisa.
- En la selección recurrente, otro clic quita una casilla; en Qt, el clic derecho
  vacía la fila.
- Filtros: valen para el mapa y todas las gráficas (en Qt, solo dentro de la
  ventana de histogramas). El histograma del atributo filtrado sigue mostrando
  todos sus valores, con los intervalos marcados.
- El CSV tiene las mismas filas que el de Qt, ordenadas por hora de recogida (en
  Qt, sin orden).
- Barrios: la serie temporal por barrio (doble clic en Qt) se obtiene aquí
  convirtiendo el barrio en región con doble clic. Los barrios sin viajes no se
  rellenan. Explore no muestra esta capa.
- Varios mapas: van lado a lado en la misma página, hasta tres, y una sola barra
  lateral controla el mapa activo (en Qt, cada mapa es una ventana con sus
  controles). Se enlazan por separado la posición, los pasos de tiempo y las
  gráficas (atributo y escala vertical).
- Colores de los grupos de regiones: el esquema Dark2 de D3 sin su naranja (seis
  colores, más su gris cuando se acaban), en lugar de los diez de Qt, para que
  ninguno se parezca al azul y al rojo de los puntos. Los intervalos de Explore,
  donde no hay puntos, conservan los diez (Category10 de D3, los mismos de Qt).
- Animación: en Qt no funciona en macOS; aquí sí. Anima hasta 20 000 viajes de la
  selección. Los que tienen un extremo fuera del mapa de calles de Manhattan, como
  los de los aeropuertos, se pueden añadir en línea recta con la casilla "Outside
  Manhattan"; Qt no los anima. Los taxis solo se ven mientras viajan: Qt los deja quietos en su
  origen antes de salir y en su destino al llegar. No hay control del tamaño.
- Con datos muestreados, la web muestra estimaciones de los viajes reales con su
  margen; Qt muestra los conteos de la muestra. Sin `--sample`, los números son
  los de Qt.
- Propinas por viaje y por milla: la web usa solo viajes con tarjeta, salvo que se
  pida lo contrario; Qt promedia sobre todos. Pago y pasajeros solo se filtran en la web.
- "Versus" (comparar con lo usual), "Does it hold nearby?" y las pestañas "Unusual"
  y "Similar days" solo existen en la web, y la pestaña "Flows" también.
- Faltan los campos extra de `data/extra_fields.txt`, que hoy están inactivos.

## Avances

### 2026-12-26: TaxiVis++, paso 12: datos actuales, por zona

- Los archivos de la TLC desde 2016 ya no traen coordenadas: dan una de 263 zonas
  de taxi para cada extremo del viaje. A cambio cubren Uber y Lyft y, desde el 5 de
  enero de 2025, la tarifa de congestión. `src/preprocess/tlc_zones.py` convierte
  los archivos mensuales (Parquet, leídos con DuckDB) en un índice que la
  herramienta abre, con cada viaje en un punto de su zona, el servicio y la tarifa
  cobrada; y convierte el shapefile de zonas de la TLC al formato de los barrios.
- Con esos datos (`--zones`), la página trabaja por zona y no muestra lo que no
  sabe: sin puntos, sin mapa de calor, sin animación y sin "Explore"; la capa de
  zonas está encendida desde el inicio. Lo que se dibuja se convierte en las zonas
  que hay debajo, con su nombre en la lista. Unusual, Why, Flows y Similar days van
  por zona.
- Nuevo en filtros: "Service" (Any, Yellow, Uber, Lyft) y "Congestion fee". "Why"
  tiene el servicio como una forma más de separar los viajes, y las preguntas en
  palabras lo conocen.
- Comprobado: los nombres de las 263 zonas coinciden con la tabla de la TLC; la
  proyección (plano estatal de Nueva York, en pies, a grados) pone el punto de la
  isla de la Estatua de la Libertad a metros del real; y el punto de cada zona cae
  en su zona y en ninguna otra. El clima de Central Park se amplió a 2024 y 2025.
- Con datos reales. Una muestra de un día va en el repositorio para las pruebas: el
  5 de enero de 2025, primer día de la tarifa, con 79.620 viajes de taxi amarillo,
  442.527 de Uber y 143.313 de Lyft (se guarda 1 de cada 60). Y un índice de seis
  meses de taxi amarillo, 22,3 millones de viajes: los viajes con tarifa cobrada
  pasan de 0 a 73 o 74 de cada 100 desde enero; la semana del 13 de enero tuvo
  844.000 viajes, la del 9 de diciembre 1.001.000 y la del 10 de marzo 943.000. El
  martes 14 de enero está dentro de lo usual contra los ocho martes anteriores, y
  lo único que destaca son las recogidas en West Chelsea/Hudson Yards, el doble de
  lo usual.
- El índice completo, `data/tlc_2024-10_2025-03_zones_sampled_10.kdtrip`: seis meses
  de los tres servicios, 143,7 millones de viajes de los que guarda 14,4 millones (1
  de cada 10), en 1,4 GB. Convertir los doce archivos tarda 20 segundos y construir
  el índice 2; el servidor arranca en un segundo y "Why" de una semana entera
  responde en 0,3 s. La descarga fue lo lento: 3,2 GB a entre 50 KB/s y 1 MB/s.
- Qué muestra de la tarifa, que empezó el 5 de enero de 2025. Desde entonces se
  cobra a 73 o 74 de cada 100 viajes de taxi amarillo, a 34 o 35 de Uber y a 36 o 37
  de Lyft. Por semana: amarillo 887.000 a mediados de octubre, 1.001.000 a
  principios de diciembre, 844.000 a mediados de enero y 943.000 a mediados de
  marzo; Uber 3,41, 4,03, 3,55 y 3,35 millones; Lyft 1,14, 1,21, 1,12 y 1,29
  millones. La semana del 13 de enero, contra las ocho anteriores, está dentro de
  lo usual (1% abajo), y ningún servicio se aparta del conjunto: en el número de
  viajes de esa semana no se ve un efecto de la tarifa. Las ocho semanas anteriores
  incluyen las fiestas, así que esa comparación es poco fina; con solo seis meses no
  hay otro año con que comparar.
- Límites: no se sabe nada dentro de una zona; un viaje de Uber o Lyft no dice
  cuántos pasajeros llevó y cuenta como pagado con tarjeta; la tarifa base de esos
  viajes no incluye impuestos ni cargos; no hay otros años que comparar con solo
  seis meses. Con la fila "Service", el panel izquierdo cabe justo en una ventana
  de 700 píxeles de alto.

### 2026-12-26: TaxiVis++, paso 11: preguntar con palabras

- "Ask", en la barra superior, abre una caja para escribir la pregunta como se
  diría: "trips from JFK to Midtown on rainy Fridays of 2012, from 5 to 8 PM". Un
  modelo de lenguaje la lee y devuelve una consulta en las partes que tiene la
  página: tiempo (un rango o una selección recurrente), barrios como regiones (con
  enlaces para "de A a B"), filtros, con qué comparar, y qué lista o capa abrir.
- La respuesta nunca es un número ni una frase sobre los viajes: es la consulta
  dibujada, que se edita como cualquier otra. La caja dice cómo la leyó ("Read
  as"), cómo tomó cada palabra ambigua ("evening" como 5 PM a 8 PM), y qué no cabe
  en una consulta o no pudo dibujar ("Not in the query"). "Back" vuelve a la
  consulta anterior.
- La página no confía en el modelo: comprueba la forma de la respuesta, que los
  barrios existan y que los tiempos estén en los datos; lo que no pasa se deja
  como estaba y se dice. La siguiente pregunta parte de la consulta que hay, así
  que "only those of 2 miles or more" se suma. El paso del historial lleva la
  pregunta como nota.
- Qué sale del equipo: la pregunta, la consulta en pantalla por nombres de barrios
  (las regiones dibujadas a mano solo se cuentan) y el vocabulario de los datos.
  Ningún viaje, conteo ni coordenada. Lo envía un programa aparte, `web/ask/ask.ts`,
  que el servidor ejecuta por pregunta (`--ask`); el servidor no sale a la red.
- Modelo: Claude Opus 5.6 con el SDK oficial, salida estructurada (la respuesta
  tiene que cumplir un esquema), esfuerzo `medium` y las instrucciones marcadas
  para caché. Se cambia con `TAXIVIS_ASK_MODEL` y `TAXIVIS_ASK_EFFORT`.
- Pruebas, todas sin salir a la red: `web_ask_check` comprueba la petición y cada
  tipo de respuesta contra un servidor que imita la API; las del servidor y las de
  la página usan un programa que hace de modelo.
- Probado con el modelo real el mismo día, con nueve preguntas en el dataset
  grande: una sola petición por pregunta, de 3 a 9 segundos, unos 4.500 tokens de
  entrada (casi todos leídos de la caché) y de 250 a 950 de salida. Se leyeron
  como la consulta pedida, salvo un límite ("shorter than 20 minutes" volvió como
  20 o menos; con la instrucción corregida, "under 20 minutes" vuelve como 19):
  "the day hurricane Sandy hit New York" fue el
  lunes 29 de octubre de 2012, contra las semanas de alrededor y con "Why" abierto;
  "the airports" fueron LGA, JFK y EWR; "Wall Street", el Financial District; una
  en español se leyó y se explicó en español; y una sobre los taxis del año que
  viene dejó la consulta como estaba y dijo por qué.
- Sin medir: nueve preguntas no dicen qué tan bien lee. Falta un banco de
  preguntas con la consulta esperada (tiene costo).
- Límites: una región que no sea un barrio no se puede pedir; no responde con
  palabras; no hay conversación, cada pregunta va sola con la consulta en pantalla.
  El modelo conserva lo que la pregunta no menciona, también los filtros, y lo
  dice: hay que quitarlos a mano o pedirlo.

### 2026-12-26: TaxiVis++, paso 10: por qué es así

- "Why?", en el resumen, y la pestaña "Why" dicen de qué está hecha la diferencia
  con lo usual: las partes de la selección que cambiaron más, o menos, que el
  conjunto. Una parte son los viajes que además cumplen una condición de las que
  forman una consulta: unas horas, el barrio donde empiezan o donde terminan, pago
  con tarjeta o efectivo, o un rango de distancia, tarifa, duración o pasajeros.
- Cada fila es una consulta: un clic la añade (las horas pasan a ser el tiempo, el
  barrio una región, el rango un filtro) y la lista se vuelve a preguntar sobre la
  consulta más estrecha. "Back" vuelve a la anterior para probar otra parte. El
  número de la fila es el que da esa consulta, y cada una queda en el historial.
- Las regiones son alternativas entre sí, así que un barrio solo estrecha la
  consulta en el extremo que las regiones dejan libre, con enlaces; y un atributo
  ya filtrado no se divide más. La lista dice qué formas están cerradas y por qué.
- También dice cómo fue el día ("Rain, 17 mm") y qué muestra la misma selección
  contra los días como ese. "Days like it" es una comparación nueva en Versus: el
  mismo día de la semana y las mismas horas en las ocho semanas más cercanas, hasta
  medio año, cuyo día fue del mismo tipo (seco, lluvia, nieve o feriado).
- El día de Sandy (74% bajo lo usual): la noche desde las 6 PM, 93% abajo; los
  destinos LGA y JFK, 99% y 96%; Battery Park, 95%; las tarifas de 45 dólares o más,
  94%. Harlem, igual que siempre. Contra ocho días de lluvia: 75% abajo, así que la
  lluvia no lo explica. Irene: hasta las 11 AM, 99% abajo, y los aeropuertos sin viajes.
  El maratón de 2011: Central Park, 52% abajo. La nevada del 27 de enero de 2011:
  de 1 a 11 AM, 68% abajo, y los viajes de 15 a 30 minutos pesan más.
- Cómo decide (`web/server/Why.hpp`): si todo hubiera cambiado por igual, cada
  parte seguiría siendo su proporción usual de la selección. Se compara la
  proporción de ahora con las de los tiempos comparables, con la mediana y la
  desviación robusta de siempre, nunca menor que el error de contar. Límite: 5
  desviaciones y 10 viajes en los datos. `web_why_check` lo mide: 400 de 400
  selecciones inventadas que cambian por igual no dan ninguna parte; un barrio con
  6% de los viajes que pierde la mitad se encuentra 95 veces de 100. En el dataset
  grande, de 975 días con volumen normal, el 76% no da ninguna parte y nueve de
  cada diez dan tres o menos. Un día entero tarda unos 70 ms; cuatro semanas, 0,4 s.
- De paso: Versus con "Other years" en datos de un solo año decía "…" para
  siempre; ahora dice que no hay otros años. La pestaña "Scatter Plot" se llama
  "Scatter" para que quepan las seis. La prueba de robustez pregunta también contra
  los días como ese.
- En la literatura: una sección nueva sobre los motores de explicación de bases de
  datos (Scorpion, DIFF, MacroBase y otros dos), con los datos de cada referencia
  confirmados en Crossref; falta leerlos antes de citar lo que dicen.
- Límites: no hay eventos ni otra causa externa que el clima diario y los
  feriados; una respuesta es una sola condición, no una combinación; los rangos de
  cada atributo son fijos; un barrio se cuenta con todo su
  contorno y se consulta con su pieza mayor; solo cuenta viajes, no tarifas ni
  propinas; una selección recurrente no se pregunta.

### 2026-12-26: TaxiVis++, paso 9: el historial del análisis

- "History", en la barra superior, muestra en la parte derecha los pasos del
  análisis. Una consulta que se queda un segundo en pantalla es un paso; las que
  solo se atraviesan, al pasar los días con ◄ ►, no. Cada paso dice qué cambió,
  cuándo y qué encontró, con las palabras del resumen: los viajes, la comparación
  con lo usual y, si se pidió, la prueba de robustez.
- Un clic vuelve a un paso: la consulta y cómo se veía (capas, mapas, gráficas),
  sin recargar los mapas. Lo que se consulta desde ahí es un paso nuevo que dice
  de dónde sale ("from 2"): el historial es un árbol dibujado como lista, y los
  pasos que llevan al actual tienen el número oscuro.
- Cada paso lleva una nota, desde su fila o desde "Add a note" en el resumen. La
  nota se ve junto al resumen cuando la página está en ese paso. "With notes" deja
  solo los pasos anotados.
- Se guarda en el navegador, por dataset: recargar o cerrar no lo pierde. Guarda
  200 pasos; al pasar de ahí se van los más antiguos sin nota.
- Para llevárselo: "Report", un texto en Markdown con la nota, la consulta en
  palabras, lo encontrado y un enlace que abre cada paso, con los números que
  mostró la página; "Save", un JSON con la consulta de cada mapa tal como la toma
  el servidor; "Open", que suma los pasos de un archivo y rechaza uno de otros
  datos; y "Clear", con doble clic.
- De paso: el resumen ya no junta por un instante los viajes de la consulta nueva
  con lo usual de la anterior; y junto a varios mapas la barra superior deja de
  mostrar el tamaño del dataset, para que quepa el periodo.
- Límites: no hay deshacer con el teclado ni miniatura de cada paso; el historial
  es de un navegador y solo se comparte con "Save"; un cambio de capas o de zoom no
  es un paso.

### 2026-12-24: la interfaz, repensada en tres partes

- Por qué: con los pasos 1 a 8 la interfaz había crecido por agregación. La leyenda
  tapaba un cuarto del mapa (conteo, comparación, robustez y escalas juntas), el
  panel inferior mezclaba seis pestañas de dos tipos y mostraba cinco filas de la
  lista, y la comparación con lo usual estaba repartida en cuatro sitios.
- Ahora cada parte tiene una función. Izquierda: la consulta. Centro: los mapas,
  con la serie temporal siempre visible debajo de cada uno. Derecha: los
  hallazgos del mapa activo, con toda la altura para sus filas.
- El resumen reúne lo que antes estaba disperso: los viajes, "Versus", la frase
  contra lo usual y "Does it hold nearby?". La leyenda del mapa queda solo con las
  escalas de color y sus opciones.
- La selección de tiempo regular gana una fila "Length" (1 hora, 1 día, 1 semana,
  1 mes) en el lugar que dejó "Versus".
- "Findings", en la barra superior, oculta la parte derecha y da su sitio al
  mapa; cada mapa dice entonces sus viajes en su título. Con varios mapas, cada
  título lleva siempre su conteo.
- Medido a 1440 × 810: el mapa pasa de 470 a 566 px de alto y la lista de lugares
  inusuales de 5 a 9 filas visibles.

### 2026-12-24: TaxiVis++, paso 8: de dónde a dónde

- Pestaña "Flows": una matriz con los viajes de la selección desde cada barrio
  (filas) hacia cada otro (columnas), para los diez con más viajes y "Elsewhere"
  para el resto. Cada viaje cae en una celda; cada celda lleva su número y un tono
  más oscuro cuantos más viajes. Al lado, los ocho flujos más grandes con su margen.
- Señalar una celda resalta en el mapa el barrio de origen en el azul de las
  recogidas y el de destino en el rojo de los destinos. Un clic consulta esos
  viajes: dos regiones y el enlace entre ellas. La matriz sigue entera y la
  siguiente celda reemplaza esas regiones. La diagonal son los viajes que no salen
  del barrio.
- Es de la selección: tiempo, filtros y regiones dibujadas. Como las regiones se
  suman, con regiones propias las celdas solo muestran y no se abren.
- Coincide con los conteos por barrio (cada fila suma las recogidas del barrio y
  cada columna sus destinos). Tarda 15 ms para un día y 38 ms para un mes; los diez
  barrios con más viajes concentran el 68 % de las recogidas de un día corriente.
- Límites: solo conteos; todavía no se compara con lo usual. La matriz muestra
  diez barrios.

### 2026-12-24: TaxiVis++, paso 7: días por cómo fueron

- La selección recurrente tiene una fila más, "Only": Dry, Rain, Snow o Holiday.
  Con las filas de días y horas da "las tardes de los días laborables de lluvia de
  2012". Cabe en el mismo alto que antes: el panel sigue sin scroll.
- Cada día es de un solo tipo: feriado federal, con el clima que tenga; si no,
  nieve (cayó una pulgada o más); si no, lluvia (un milímetro o más); si no, seco.
  Así "Dry" es un día seco corriente, con el que comparar los demás.
- La cabecera dice cómo fue el día consultado ("Christmas Day · rain, 2 mm") y
  cada fila de "Similar days" también: ayuda a explicar lo que se encuentra.
- Los feriados se calculan por la fecha. El clima es el de Central Park, de los
  resúmenes diarios de NOAA de 2009 a 2013, guardado en
  `data/weather_central_park.csv` (107 KB; el comando para rehacerlo está en
  `web/README.md`). `GET /api/days` lo sirve y `web_calendar_check` lo comprueba.
- Con el dataset grande: 1 039 días secos, 352 de lluvia, 30 de nieve y 40
  feriados. En las tardes laborables de 2012, de 5 a 8 PM, las 71 de lluvia tienen
  un 2 % menos de viajes por hora que las 181 secas y van más despacio (11,6 ± 0,2
  frente a 12,1 ± 0,2 millas por hora).
- Límites: el clima es del día entero y de un solo lugar, así que un día de lluvia
  pudo tener la tarde seca. No hay eventos (desfiles, partidos) ni temperatura
  como criterio.

### 2026-12-24: TaxiVis++, paso 6: prueba de robustez

- "Does it hold nearby?", en la leyenda del mapa bajo lo que dice contra lo usual:
  hace la misma pregunta a consultas a un décimo de distancia. Cada región movida
  al norte, este, sur y oeste un décimo de su lado menor, un décimo más grande y
  más pequeña; las horas un décimo antes, después, más largas y más cortas; y las
  otras dos opciones de Versus.
- Responde "Holds: all 12 nearby queries are also below usual, by 77% to 83%" o
  "Fragile: only 10 of the 11… It changes with where the regions end", y dibuja
  cada consulta vecina como un punto según cuánto se aparta de lo usual, relleno
  si queda fuera de su rango, junto a la línea de la consulta misma.
- Tarda unos 0,2 s con el dataset grande (7 a 13 consultas). Se hace al pedirla y
  se olvida al cambiar la consulta.
- Por qué importa, medido en 300 días de 2012 con el total de la ciudad: 31 días
  quedan fuera de su rango usual, y en 18 de ellos alguna consulta vecina dice que
  no. El Memorial Day está 28 % por debajo de los lunes de alrededor, y dentro de
  lo usual frente a los mismos lunes de otros años, que también son Memorial Day.
- Límites: solo donde hay comparación con lo usual (un intervalo de tiempo y
  Versus elegido). Todas las regiones se mueven a la vez.

### 2026-12-24: TaxiVis++, paso 5: días como este

- Pestaña "Similar days": los días de los datos más parecidos al día consultado.
  Cada fila dibuja ese día hora a hora sobre la forma del día consultado, con sus
  viajes y cuánto tienen en común. Un clic consulta ese día; "Explore them" abre el
  día y los nueve más parecidos lado a lado, con mapas de calor y gráficas juntas.
- Parecido: la parte de los viajes que los dos días tienen en común, barrio por
  barrio y hora por hora. Un día con el mismo ritmo y la mitad de viajes tiene dos
  tercios en común.
- La muestra pone un techo: dos muestras del mismo día no coincidirían del todo.
  La marca en cada barra dice cuánto coincidirían; un día que la alcanza es tan
  parecido como los datos permiten decir.
- Ejemplos: un martes cualquiera llega al 99 % de esa marca con otros martes y
  miércoles; Navidad de 2012 encuentra las de 2011 y 2009; el lunes de Sandy no
  comparte más del 59 % con ningún día, frente a una marca del 83 %.
- Medido con `web_similar_check`: los días de tormenta plantados entre días
  corrientes se encuentran entre sí 240 de 240 veces; en el dataset grande, el día
  más parecido a cada día es de su mismo tipo (laborable o fin de semana) el 98,8 %
  de las veces. Tarda de 12 a 22 ms por día.
- Límites: es de toda la ciudad y todos los viajes, sin regiones ni filtros; una
  semana como máximo. Falta la otra mitad de la idea, "barrios con el mismo
  ritmo", que necesita una forma de elegir el barrio.

### 2026-12-24: TaxiVis++, paso 4: lugares y horas inusuales

- Pestaña "Unusual", junto a las gráficas: los barrios y horas del día consultado
  que se apartan de lo usual, de mayor a menor diferencia. Cada fila trae el
  barrio, las horas, su serie hora a hora sobre la banda de lo usual, los viajes y
  lo que suelen ser.
- Señalar una fila resalta el barrio en el mapa. Un clic lo abre como consulta:
  el barrio como región, esas horas y la misma comparación. La lista es del día
  entero, así que sigue ahí al volver, y la siguiente fila reemplaza la región de
  la anterior.
- Cómo decide: mira cada barrio en todos los tramos de 1 a 24 horas, contra las
  mismas horas de las fechas comparables, y marca los que se alejan más de 6
  desviaciones ordinarias de su mediana. Une los tramos vecinos del mismo signo.
  Usa la tabla del paso 3: de 4 a 13 ms por día.
- El límite es alto porque se miran miles de tramos. Medido con
  `web_unusual_check`: en 400 días corrientes inventados no marca nada; en los 930
  días del dataset grande, el 56 % no da nada y nueve de cada diez dan tres o menos.
- Lo que la muestra de 1 en 24 deja ver: una caída a la mitad durante cuatro horas
  se encuentra nueve de cada diez veces en un barrio de 2 000 viajes por hora,
  cuatro de cada diez en uno de 1 000 y casi nunca en uno de 500.
- Ejemplos: el lunes de Sandy, 28 diferencias (Midtown, todo el día, −73 %); un
  martes cualquiera (16 de octubre de 2012), ninguna; San Patricio de 2012, East
  Village de 3 a 9 PM, +56 %. En la semana de Sandy une "Midtown, del domingo
  6 PM al miércoles 3 PM, −61 %".
- Límites: es de todos los viajes, sin regiones ni filtros; no compara los días
  con cambio de hora ni más de 31 días; los números de la lista cuentan los viajes
  que empiezan en esas horas, y la consulta abierta solo los que también terminan
  en ellas, así que pueden diferir un poco.

### 2026-12-24: TaxiVis++, paso 3: tabla de barrio por hora

- Al arrancar, el servidor cuenta los viajes de cada barrio en cada hora de los
  datos: recogidas por la hora en que empiezan y destinos por la hora en que
  terminan. Con el dataset grande son 132 barrios por 35 088 horas, 36 MB, y tarda
  0,14 s (el arranque pasa de 0,44 a 0,58 s).
- Para qué sirve: mirar muchos lugares y horas a la vez. Las horas de todos los
  barrios para un día y sus ocho semanas de alrededor salen en menos de 1 ms cada
  día; preguntar al índice hora por hora los cuatro años tarda minutos. Es la base
  de los pasos 4 y 5. `POST /api/hours` la consulta.
- El barrio de un punto sale ahora de una rejilla sobre los contornos, con las
  mismas respuestas que antes: la paridad con Qt se mantiene (39 096 viajes por
  barrio y 18 920 por destino).
- `web_place_hours_check` compara la tabla con los viajes contados uno a uno
  (75 012 números con 148 402 viajes de tres semanas al azar) y la rejilla con los
  contornos en 837 814 puntos, incluidos los vértices de cada contorno.
- La tabla tiene todos los viajes, sin regiones ni filtros, y una hora incluye los
  viajes que empiezan en ella aunque terminen después; una consulta de esa hora
  solo los que también terminan en ella.
- Hallazgo: el índice del dataset grande tiene unos pocos viajes fuera de lugar.
  La comprobación lo detectó porque una hora de 2011 daba 403 o 405 viajes según
  el rango consultado. La tabla lee el archivo en orden y no lo hereda.

### 2026-12-24: barra lateral que cabe entera y leyenda sobre el mapa

- La barra lateral ya no hace scroll: pasó de 1 309 px de contenido a caber en
  ventanas desde 700 px de alto, también con tres mapas, dos regiones y un filtro.
  Su espaciado se ajusta a la altura de la ventana y la lista de regiones ocupa lo
  que sobra. Las dos formas de elegir el tiempo ocupan lo mismo, así que nada se
  mueve al cambiar entre ellas.
- Las etiquetas de todos los bloques comparten una columna. Las pistas de dibujo
  pasaron al pie del mapa, mientras la herramienta está activa.
- Cada mapa lleva su leyenda: el conteo de viajes, la comparación con lo usual y
  una barra de color por capa activa. Sus números siguen a los datos (el barrio
  más concurrido; el punto más concurrido del mapa de calor relativo). Las
  opciones que cambian el significado de los colores están junto a su barra. Se
  pliega con la flecha de su esquina.
- Capas: cinco interruptores en la barra. El zoom pasó arriba a la derecha y los
  avisos, al pie del mapa.

### 2026-12-24: TaxiVis++, paso 2: comparado con lo usual

- "Versus", en Time, compara la consulta con otras fechas: las cuatro semanas
  antes y las cuatro después, las ocho anteriores, o las cinco semanas más cercanas
  de cada otro año. Todas conservan el día de la semana y las horas.
- La serie dibuja lo usual detrás: la mediana en línea discontinua y una banda con
  el rango en que cae un periodo corriente. El total y el globo de cada barrio lo
  dicen en palabras, y el mapa de barrios pasa a "menos o más que lo usual".
- Rango usual: la mediana ± 3,5 desviaciones robustas (el z modificado de
  Iglewicz y Hoaglin, 1993). Una semana rara entre las comparadas, como la de un
  huracán, no lo ensancha. Con menos de 4 fechas con viajes no hay valor usual.
- "Por encima" o "por debajo" solo se dice si todo el margen de error queda fuera
  de ese rango. Un barrio que suele tener menos de 10 viajes en los datos no se
  compara y se dibuja tramado.
- Medido con `web_uncertainty_check` en el dataset grande: el rango contiene el
  90,9 % de 23 589 horas y el 89,7 % de 984 días (incluidos feriados y tormentas).
  El rango entre los percentiles 10 y 90, que fue el primer intento, solo el 69 %:
  marcaba como raro uno de cada tres días corrientes.
- Lunes del huracán Sandy (29 de octubre de 2012): 113 736 viajes, 74 % por debajo
  de lo usual (436 000; rango de 376 000 a 496 000). El lunes 15 de octubre queda
  dentro del rango. Cada comparación tarda de 50 a 60 ms.
- Límites: solo con un intervalo de tiempo (no con selección recurrente). El 31 de
  diciembre de 2012 solo tiene 4 de sus 8 semanas, porque los datos acaban ese día.

### 2026-12-24: TaxiVis++, paso 1: números honestos

- Con `--sample 24` el servidor da estimaciones de los viajes reales y la mitad de
  su intervalo del 95 %: en el total, las series, los histogramas, los barrios y
  Explore. Las medias llevan su propio margen y no se multiplican.
- La muestra es sistemática: se quedó con un viaje de cada 24 en orden de
  recogida. Por eso el total de la ciudad es casi exacto (452 088 ± 19 el 31 de
  diciembre de 2012) y una región lleva margen (54 400 ± 2 100 en dos regiones).
- Comprobado con `web_uncertainty_check`: tomando uno de cada ocho viajes de un
  día y comparando con el día entero, los intervalos contienen el valor real el 95
  a 96 % de las veces en conteos y totales, y el 93 a 94 % en medias y cocientes.
  La fórmula habitual, sqrt(n), sería tres veces más ancha para selecciones grandes.
- Con menos de 10 viajes en los datos, una media no lleva intervalo y un barrio se
  dibuja tramado.
- El efectivo casi nunca registra propina (0,0 % de sus viajes, frente al 97,5 %
  con tarjeta), y la tarjeta pasó del 27 % de los viajes en 2009 al 50 % en 2012.
  Las propinas por viaje y por milla, su histograma y su scatter usan ahora solo
  viajes con tarjeta; "Card trips only" se puede desmarcar.
- El código de pago cambia de un archivo a otro, así que el servidor reconoce la
  tarjeta por los datos: el código cuyos viajes registran propina.
- Filtros nuevos: pago (tarjeta o efectivo) y pasajeros.

### 2026-12-24: filtros con varios intervalos y gráficas enlazadas

- Arrastrar con Shift sobre el histograma añade otro intervalo del mismo atributo;
  pasan los viajes que caen en cualquiera. Coincide con Qt (`web_plot_parity`).
- "Link plots" hace que las gráficas de todos los mapas muestren lo mismo, con
  una escala vertical que las abarca a todas.

### 2026-12-24: lo que faltaba de Qt (fase 8)

- "All attributes", junto a las gráficas, abre una gráfica pequeña por atributo:
  14 series o 4 histogramas. Arrastrar sobre cualquiera consulta o filtra.
- Barrios: "Destinations of the one pointed at" colorea los demás por cuántas
  recogidas del barrio señalado reciben. Doble clic convierte el barrio en región.
- Mapa de calor: "Relative to the busiest place" compara lugares en vez de
  contar viajes por hora.
- La escala relativa y los destinos coinciden con Qt (`web_heat_parity`: 6 mapas
  y 18 920 viajes por destino con el dataset grande).

### 2026-12-24: animación de viajes

- Cada viaje recorre el camino más corto por las calles de Manhattan entre su
  recogida y su destino, en el tiempo que duró. Las rutas son estimadas.
- Las rutas y sus tiempos coinciden con los de la animación de Qt (866 rutas y
  35 261 tramos comparados con el dataset grande, `web_route_parity`).
- Con el dataset grande: las rutas de los 18 837 viajes de un día en 0,19 s
  (15 562 tienen ruta), y la animación a 60 cuadros por segundo.

### 2026-12-24: regiones más visibles

- Las regiones se dibujan sobre los viajes; antes los puntos tapaban el contorno.
- Colores de grupo del esquema Dark2 de D3, sin azul, naranja ni rojo.

### 2026-12-24: herramientas de dibujo

- La herramienta elegida queda activa para dibujar varias regiones, hasta pulsarla
  de nuevo, elegir otra o pulsar Esc. No hay botón "Select": sin herramienta,
  arrastrar mueve el mapa.
- La región nueva queda seleccionada. Con cualquier herramienta, arrastrar una
  región la mueve, arrastrar un vértice la ajusta, un clic la selecciona y su × la
  borra: la herramienta solo actúa sobre el mapa vacío.
- Por eso una región no puede empezar a dibujarse dentro de otra.

### 2026-12-24: varios mapas enlazados

- "Add map" abre otro mapa, copia del activo, con su propia consulta, regiones,
  filtros, capas y gráficas. Un clic en un mapa lo vuelve el activo.
- "Link position" (activo al abrir) mueve los mapas juntos. "Link time" hace que
  los pasos ◄ ► avancen todos; sin él, solo el mapa activo.
- Los enlaces guardan todos los mapas; los enlaces anteriores siguen abriendo.

### 2026-12-24: capa de barrios

- Colorea los 132 barrios de `data/neighborhoods.txt` por sus recogidas, destinos
  o viajes que empiezan y terminan dentro, según el tipo elegido. Al señalar uno
  muestra su nombre y su número.
- Los conteos coinciden con la capa de Qt (39 096 viajes comparados,
  `web_heat_parity`). Con el dataset grande, 21 ms un día y 85 ms un mes.

### 2026-12-24: CSV y enlaces

- "Export CSV" descarga los viajes seleccionados; 18 837 filas iguales a las del
  archivo de Qt para el mismo día (`web_query_parity`).
- La dirección del navegador guarda siempre la vista: tiempo o selección
  recurrente, regiones, filtros, capas, posición del mapa y gráfica. "Copy link"
  la copia. Un enlace roto o incompleto abre la vista inicial.

### 2026-12-24: rediseño de Explore

- Vista completa en lugar de ventana. Cada intervalo es una tarjeta con su color,
  su total de viajes y una barra que lo compara con el mayor.
- Al pasar sobre una tarjeta se destaca su curva en las gráficas. "Open" lleva ese
  intervalo al mapa principal.

### 2026-12-24: filtros por atributo

- Tarifa, propina, distancia y duración. Dejan los mismos viajes que los
  intervalos del histograma de Qt (`web_plot_parity`).

### 2026-12-24: rediseño de la interfaz

- Barra lateral con tres paneles en lugar de cajas flotantes sobre el mapa.
- Selección recurrente en rejillas alineadas (6 meses por fila, 12 horas por fila)
  con el significado de "ninguno" a la vista: "every day", "all day".
- Regiones: tipo con sus colores, herramientas con iconos y una pista de uso, y la
  lista de regiones y enlaces numerados como en el mapa.
- Capas con interruptores y leyendas fijas; el conteo de viajes vive ahí.

### 2026-12-24: fase 4

- Figura 12 del paper: Explore desde el 28 de octubre de 2012, 7 pasos de un día.
  El lunes casi no hay taxis y el sur de Manhattan no se recupera hasta el sábado.
- Figura 11: selección recurrente con 2011 y 2012, mayo, lunes. Los dos Memorial
  Day tienen unos 14 000 viajes; los otros lunes, entre 19 000 y 20 500.
- Los mapas de calor coinciden con los de Qt (menos del 0,2 % de píxeles
  distintos, por redondeo). Con el dataset grande, 40 ms un día y 55 ms un mes;
  la semana de Sandy aparece en 0,2 s.

### 2026-12-24: unidades en la app Qt

- La comparación con la web mostró atributos dibujados en centésimas de lo que
  dice su eje: Fare y Tips per Mile, los dos de peajes y Distance en el scatter.
  Corregidos en Qt. Un intervalo sin millas da ahora 0 por milla en las dos.

### 2026-12-24: fase 3

- Los valores de las tres gráficas coinciden con los widgets de Qt en 24 consultas
  aleatorias, con la muestra y con el dataset grande (57 697 valores).
- Respuesta con el dataset grande: serie e histograma, 5 ms un día y 17 ms un mes;
  scatter, 7 ms un día y 57 ms un mes.
- Del 21 de octubre al 4 de noviembre de 2012 se ve la caída por el huracán Sandy.

### 2026-12-24: fase 2

- Regiones, enlaces y grupos con las reglas de la app Qt. Los puntos del mapa
  siguen en azul y rojo; el color del grupo se usará en las gráficas (fase 3).
- Agrupar no repite la consulta; mover una región consulta al soltarla.
- Pasan las 14 pruebas de navegador y modelo, y las 7 de CTest.

### 2026-12-24: fase 1

- 120 consultas aleatorias, 74 de ellas con regiones que tienen viajes, dan los
  mismos viajes que la app Qt con el dataset grande; también con la muestra.
- Respuesta del servidor con el dataset grande (21,9 M de viajes), en este equipo:
  una hora 4 ms, un día 6 ms, una semana 12 ms, un mes 54 ms.
