# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TaxiVis (also referred to as TLCVis) is a Qt6-based visual analytics application for exploring NYC taxi trip data. The application provides interactive visualization of taxi trips using OpenGL rendering, with support for spatial and temporal queries.

## Build System

### Building the Main Application

The project uses CMake (minimum 3.16) as its primary build system:

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=/opt/homebrew/opt/qt
cmake --build build -j4
ctest --test-dir build --output-on-failure
```

The root build includes the GUI, preprocessing tools, and CTest regression suite.
Python 3 is required for tests; use `-DBUILD_TESTING=OFF` to omit them.
Use the Qt prefix appropriate to the host. Generated build directories are ignored.

### Preprocessing Tools

Executables: `csv2Binary`, `newFormatCsv2Binary`, `multiCsv2Binary`,
`build_kdtrip`, `sampling`, `testQuery`, `unif96_to_bin`, `legacy_kdtrip_convert`
(rewrites legacy 40-byte-trip `.kdtrip` indexes into the current layout).
`kdtrip_check` is built when testing is enabled and compares indexed results
against brute-force filtering. Julia scripts require CSV and DataFrames.

### Dependencies

- CMake (3.16+)
- Qt 6: Core, Gui, Widgets, OpenGL, OpenGLWidgets, Network, PrintSupport
- OpenGL/GLEW (2.2+)
- Boost (1.42+): iostreams, filesystem, timer components

## Web Version

`web/` holds a browser version for internal use: a Qt-free C++ server that reuses
`KdTrip.hpp`, and a TypeScript client. See `web/README.md`; the steps and their
progress are in `PLAN-WEB.md`, which must be updated with every web change. The
desktop application is the reference for what it does: `web_query_parity`,
`web_plot_parity`, `web_heat_parity` and `web_route_parity` (CTest) compare results,
so changes to those go in both. The web version may go beyond it (TaxiVis++, in
`PLAN-WEB.md`; literature in `doc/taxivis-plus-literature.md`). With `--sample RATE`
the server answers estimates of the real trips with 95% margins
(`web/server/Uncertainty.hpp`); `web_uncertainty_check` measures how often they hold.
With a `reference` of comparable times it also answers what is usual (`Usual`, same file and check).
With `--neighborhoods` it counts at start the trips of every neighborhood in every hour (`web/server/PlaceHours.hpp`,
read with `KdTrip::begin()` in file order, not through the index); `web_place_hours_check` compares it with the trips.
`web/server/Unusual.hpp` finds in that table the neighborhoods and hours far from usual; `web_unusual_check` plants changes
and counts false alarms, and its limit (`kStandsOut`) should only change with those measurements. `web/server/Similar.hpp`
finds the days most like a day (`web_similar_check`). `web/server/Calendar.hpp` says what each day was like, from
the federal holidays and `--weather data/weather_central_park.csv` (NOAA daily summaries; `web_calendar_check`).
`web/server/Why.hpp` finds the parts of a selection (hours, neighborhoods, ranges of an attribute) whose share of its trips
is far from the usual one; `web_why_check` counts false answers and what is found of planted changes, and its limit
(`kStandsApart`) should only change with those measurements. Every part is something to add to the query
(`web/client/src/apart.ts`), so what the server counts for a part must be what the query with it gives.
Questions in words are read into a query by Claude: the server runs `web/ask/ask.ts` for each (`--ask`), which sends the
question and names, never trips, and answers a `Reading` (`web/client/src/reading.ts`, shared by that program and the page,
so it has no imports). The page checks and draws it (`asking.ts`). No test reaches the API: `web_ask_check` uses a stand-in
for it and the others `web/tests/fake_ask.py`.
TLC records since 2016 give a taxi zone for each end of a trip, not a place: `src/preprocess/tlc_zones.py` makes an index of
them with every trip at a point of its zone (`field1` the service, `field2` the congestion fee in cents), and `--zones` tells
the server. The page then draws nothing within a zone and makes regions of whole zones (`web/client/src/zones.ts`); new
features must keep to that. `data/taxi_zones.txt` and `data/taxi_zone_points.txt` come from that script, not from hand edits.
The client keeps the history of an analysis in the browser (`web/client/src/trail.ts`): a step is a query, as `asks()` reads it
from a link, so what a link keeps and what a step is must change together. Run it with `web/run.sh`; `npm test` in `web/client`
drives the built client in Chrome. `-DTAXIVIS_WEB=OFF` leaves the server out.

## Data Management

### Data Location

- Default data directory: `data/` (relative to repository root)
- Configured via `DATA_DIR` macro in [CMakeLists.txt](src/TaxiVis/CMakeLists.txt:11)
- Sample dataset: `data/sample_merged_1.kdtrip` (10,000 trips from Jan 2013)

### Data Preprocessing

The `src/preprocess/` directory contains tools to index raw taxi CSV data into the `.kdtrip` binary format used by TaxiVis. See `README.md` and `doc/data_import.md` for preprocessing instructions.

## Architecture

### Core Data Structures

**KdTrip** ([KdTrip.hpp](src/TaxiVis/KdTrip.hpp))
- Central data structure for taxi trip storage and spatial queries
- Uses memory-mapped files (Boost iostreams) for efficient data access
- `Trip` is 56 bytes: times and coordinates, four uint32 custom fields, then taxi ID, distance, monetary fields, payment code, and passengers
- Loading validates the node layout and gathers statistics in one pass
- Inclusive queries must visit both subtrees when a bound equals the split median
- `Query` struct supports range queries on time, location, and taxi ID
- `TripSet` uses boost::unordered_set for query results

**SelectionGraph** ([SelectionGraph.h](src/TaxiVis/SelectionGraph.h))
- Graph-based structure for managing spatial selections and trip filtering
- Nodes represent geographic regions (`SelectionGraphNode` wraps `Selection` geometry)
- Edges represent flow between regions
- Both nodes and edges are assigned color-coded `Group` objects for visualization
- Used by `QueryManager` to filter trips based on pickup/dropoff locations

**Selection** ([Selection.h](src/TaxiVis/Selection.h))
- Represents spatial regions using `QPainterPath` for arbitrary polygonal areas
- Supports three types: `START` (pickup), `END` (dropoff), `START_AND_END`
- Provides hit testing, translation, scaling operations for interactive manipulation

### Application Components

**Coordinator** ([coordinator.h](src/TaxiVis/coordinator.h))
- Singleton pattern for coordinating linked views
- Manages synchronization between multiple visualizations (map views, temporal plots, histograms)
- Handles shared state: plot attributes, camera position/zoom, time navigation

**QueryManager** ([querymanager.h](src/TaxiVis/querymanager.h))
- Bridges between `SelectionGraph` spatial queries and `KdTrip` data access
- Executes temporal + spatial queries and returns `TripSet` results

**MainWindow** ([mainwindow.h](src/TaxiVis/mainwindow.h))
- Primary Qt application window
- Manages UI layout and view composition
- Handles selection change events and dynamic map creation

### Rendering System

**RenderingLayer** ([RenderingLayer.hpp](src/TaxiVis/RenderingLayer.cpp))
- Abstract base class for OpenGL visualization layers
- Manages transitions between Qt painting and native OpenGL rendering
- Layers can be enabled/disabled for performance

**Layer Implementations** (`src/TaxiVis/layers/`):
- **GridMap**: Grid-based spatial aggregation visualization
- **HeatMap**: Density-based heat map rendering
- **TripAnimation**: Animated trip playback with VBO support
- **TripLocation**: Point-based trip location rendering using VBO
- **TripLocationLOD**: Level-of-detail optimized trip locations
- **Triangulator**: Geometry processing for spatial visualizations

**Shader Resources**
- GLSL shaders in `src/TaxiVis/Resources/shaders/`
- All shaders use GLSL version 1.20 (OpenGL 2.1)
- `geo2screen.120.vert`, `location.120.vert`, `paths.120.vert`, `paths.120.frag`

### Visualization Widgets

Qt-based widgets in `src/TaxiVis/`:
- **GeographicalViewWidget**: Map-based geographic visualizations
- **QMapTileWidget** / **QMapWidget**: Native OpenStreetMap tile integration with memory/disk caching and Qt Network downloads
- **HistogramWidget**: Statistical distributions
- **TemporalSeriesPlotWidget**: Time-series plotting
- **ScatterPlotWidget**: Correlation analysis
- **TimeSelectionWidget** / **TimeWidget**: Temporal navigation controls

Statistical plot widgets use the vendored QCustomPlot 2.1.1.
See `src/TaxiVis/third_party/QCustomPlot.md` for provenance and the narrow
QtPrintSupport include patch. Keep application adapters outside the vendor code.
`plot_regression` tests production widgets offscreen using Qt6 Test;
`taxivis_widgets` is shared by the GUI and this test target.

### Color Scales

Extensive color scale library in `src/TaxiVis/util/`:
- Multiple perceptually-uniform scales (divergent, sequential)
- Categorical scales (rainbow, pseudorainbow)
- Task-specific scales (heatedobject, grayscale variants)
- Extensible via `ColorScale` base class

## Running the Application

```bash
TAXIVIS_DATA=/path/to/data.kdtrip ./build/src/TaxiVis/TaxiVis
```

The application loads the indexed trip data from the configured `DATA_DIR` and launches the Qt GUI with interactive map, temporal, and statistical views.

Dataset resolution: `TAXIVIS_DATA`, then `data/2012_merged.kdtrip`, then the bundled
sample. `data/nytaxi_2009_2011_2012_sampled_24.kdtrip` (21.9M trips, 2009–2012,
converted from a legacy index; ignored by Git) may be present locally; it does
not cover the sample's dates, so run `native_interaction_check` against it with
`TAXIVIS_CHECK_START=2012-06-13T08:00:00`. Keep large datasets outside Git.

Qt 6 interactive verification is done by `native_interaction_check`
(`tests/native_interaction_check.cpp`): it drives the real window with in-process
Qt events and saves window grabs. It needs a display, GL and (on macOS) the
screen-recording permission, so it is a manual target, not a CTest case. Results
and the open merge decision are in `PLAN.md`. `make_figures` uses the same
approach to regenerate every screenshot under `doc/figs` (see `doc/figures.md`).

### Dates and time zone

`DatasetTime.hpp`: `useNewYorkTime()` sets `TZ` first thing in `main()`, so Qt local
time and the C library both use New York time on any host; new executables that show
or build dates must call it too. `populatedDays()` derives from
`KdTrip::pickupsPerHour()` the day a map opens on and the recurrent-selection years.
`dataset_time_regression` covers all of this under a Lima host zone.

### Background computation

`AsyncTask.hpp` provides the GUI-owned latest-request controller (one active and
one pending task, cooperative cancellation, context-bound result delivery).
Workers must capture values only, never widgets or mutable SelectionGraph nodes.
`SelectionSnapshot.hpp` flattens geometry into value constraints; `KdTrip::TripSet`
shares immutable pointer storage and retains mapped/synthetic record owners.
Queries, plot aggregation/sorting, layers, exploration, and CSV serialization use
these snapshots. GUI/GL work stays on the main thread. CSV publication happens on
the GUI thread after cancellation checking; QSaveFile avoids partial destination
files. Attribute dialogs use owned snapshots and revision guards. Keep the
`responsiveness_regression` CTest suite current when changing these lifetimes.
