# TaxiVis Web

Browser version of TaxiVis, for internal use. Progress: [PLAN-WEB.md](../PLAN-WEB.md).

    web/run.sh                      # then open http://127.0.0.1:8080
    web/run.sh other.kdtrip --port 9000

It needs Node.js and the build dependencies of the desktop application. The
server has no authentication and only listens on this computer. The base map
comes from OpenStreetMap, so it needs an internet connection.


## Regions

Choose Pickup, Dropoff or Either and draw a rectangle, polygon or freehand shape;
the map then shows only the trips that match any region. Link joins an origin to a
destination, and those two regions then count only through the link. Click selects,
Shift-click selects several, Delete removes and Escape cancels. Choosing a type
also changes the selected regions.

## Layout

- `server/`: C++ without Qt. Reads the index with `src/TaxiVis/KdTrip.hpp`.
- `client/`: TypeScript, React, MapLibre and deck.gl. While working on it, run
  `npm run dev` there next to the server for live reload.
- `tests/`: server API, and query parity with the desktop application (CTest).
  `npm test` in `client/` drives the built client in Google Chrome.

## API

Times are New York wall-clock text, `yyyy-mm-ddThh:mm`.

- `GET /api/meta`: trip count, initial day, first and last day, years.
- `POST /api/trips` with `{start, end, zoom?, constraints?}`. A trip must start
  and end in the range. Each constraint is `{pickup?, dropoff?}`, polygons of
  `[latitude, longitude]`; a trip needs to satisfy one of them. `zoom` limits
  the trips returned as the desktop application does. The answer is binary,
  little-endian: uint32 total, uint32 drawn, then the drawn pickups and the
  drawn dropoffs as float32 longitude, latitude pairs.
- Errors are `{"error": "..."}` with status 400.
