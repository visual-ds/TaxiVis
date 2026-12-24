# TaxiVis Web: plan y avances

Versión web de TaxiVis **para uso interno**: corre en nuestro equipo, sin acceso
público ni cuentas. Vive en `web/`, en este repositorio. Cómo usarla y su API:
[web/README.md](web/README.md).

    web/run.sh      # y abrir http://127.0.0.1:8080

**Ahora:** fase 1 terminada. **Sigue:** fase 2, regiones.

## Decisiones

- Mismo repositorio, rama `webapp`. Nada va a VIDA-NYU.
- Servidor en C++ sin Qt, que reutiliza `KdTrip.hpp`; cliente en TypeScript con
  React, MapLibre y deck.gl. El servidor filtra y agrega; el cliente dibuja.
- La app Qt es la referencia: los mismos filtros deben dar los mismos viajes.
- Misma distribución que la app Qt, con aspecto más moderno. Interfaz en inglés.
- Hora de Nueva York siempre, sin depender del equipo ni del navegador.

## Fase 1. Consulta básica ✅

- [x] Servidor: `GET /api/meta` y `POST /api/trips`
- [x] El servidor ya filtra por regiones y enlaces (falta dibujarlos en el cliente)
- [x] Mapa de Manhattan con recogidas y destinos
- [x] Fechas, tamaño de paso, ◄ ► y Query
- [x] Límite de puntos por zoom, igual que en Qt, con "Show all"
- [x] Avisos: sin viajes, fechas inválidas, error del servidor
- [x] Script de arranque `web/run.sh`
- [x] Tests: API, comparación con Qt y navegador

## Fase 2. Regiones

- [ ] Dibujar rectángulo, polígono y trazo libre
- [ ] Tipo de región: recogida, destino o ambos
- [ ] Mover y borrar
- [ ] Enlazar dos regiones (origen → destino)
- [ ] Agrupar y desagrupar, con un color por grupo

## Fase 3. Gráficas

- [ ] `POST /api/aggregate`, comparado con Qt
- [ ] Serie temporal, con todos los atributos y Num Bins
- [ ] Histograma
- [ ] Scatter

## Fase 4. Explore y mapa de calor

- [ ] Mapa de calor
- [ ] Explore: varios intervalos en paralelo con escala común
- [ ] Selección recurrente (años, meses, días, horas)
- [ ] Reproducir la figura 12 del paper (huracán Sandy)

## Fase 5. Resto de la herramienta

- [ ] Varios mapas enlazados
- [ ] Capa de barrios
- [ ] Filtros por atributo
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

## Avances

### 2026-12-24: fase 1

- 120 consultas aleatorias, 74 de ellas con regiones que tienen viajes, dan los
  mismos viajes que la app Qt con el dataset grande; también con la muestra.
- Respuesta del servidor con el dataset grande (21,9 M de viajes), en este equipo:
  una hora 4 ms, un día 6 ms, una semana 12 ms, un mes 54 ms.
