# TaxiVis Web: plan y avances

Versión web de TaxiVis **para uso interno**: corre en nuestro equipo, sin acceso
público ni cuentas. Vive en `web/`, en este repositorio. Cómo usarla y su API:
[web/README.md](web/README.md).

    web/run.sh      # y abrir http://127.0.0.1:8080

**Ahora:** fase 3 terminada. **Sigue:** fase 4, Explore y mapa de calor.

## Decisiones

- Mismo repositorio, rama `webapp`. Nada va a VIDA-NYU.
- Servidor en C++ sin Qt, que reutiliza `KdTrip.hpp`; cliente en TypeScript con
  React, MapLibre y deck.gl. El servidor filtra y agrega; el cliente dibuja.
- La app Qt es la referencia: los mismos filtros deben dar los mismos viajes.
- Misma distribución que la app Qt, con aspecto más moderno. Interfaz en inglés.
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

## Fase 4. Explore y mapa de calor

- [ ] Mapa de calor
- [ ] Explore: varios intervalos en paralelo con escala común
- [ ] Selección recurrente (años, meses, días, horas)
- [ ] Reproducir la figura 12 del paper (huracán Sandy)

## Fase 5. Resto de la herramienta

- [ ] Varios mapas enlazados
- [ ] Capa de barrios
- [ ] Filtros por atributo (en Qt, intervalos elegidos en el histograma)
- [ ] Exportar CSV
- [ ] Enlaces que guardan la vista

## Fase 6. Uso en el equipo

- [ ] Decidir si basta con cada equipo o conviene un servidor en la red interna
- [ ] Si es en red: acceso restringido y límites por consulta

## Fuera de la primera versión

Animación de viajes, cuentas de usuario, subida de datos y publicación en Internet.

## Diferencias conocidas con Qt

- Los pasos de minutos y horas usan la hora de reloj. En los dos días al año con
  cambio de hora, un paso que lo cruza se aparta una hora de la app Qt.
- El tercer tipo de región se llama "Either": acepta viajes que empiezan **o**
  terminan dentro. Qt hace lo mismo, aunque su documentación diga "y".
- No se puede enlazar una región consigo misma ni repetir un enlace.
- Una flecha se selecciona solo cerca de su trazo; en Qt, también en su prolongación.
- Los vértices se ajustan al seleccionar la región (en Qt, con Option-clic), si
  tiene 40 o menos.
- **Unidades.** La app Qt dibuja en centésimas algunos atributos que rotula en
  dólares o millas: en la serie, Fare y Tips per Mile, Tolls Amount y Tolls per
  Trip salen 100 veces menores; en el scatter, Distance sale 100 veces mayor. La
  web usa las unidades correctas. Falta decidir si se corrige en Qt.
- Un intervalo con viajes pero sin millas da 0 por milla; Qt dibuja el total.
- En el scatter, la velocidad no se trunca a un número entero y se dibujan hasta
  20 000 puntos, repartidos; los ejes cubren todos los viajes.
- La serie dibuja cada valor en el centro de su intervalo; Qt, al inicio.
- 24 intervalos en la serie y 50 en el histograma al abrir (10 en Qt).
- Faltan los campos extra de `data/extra_fields.txt`, que hoy están inactivos.

## Avances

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
