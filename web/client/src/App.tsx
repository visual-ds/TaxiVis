import { useEffect, useState } from 'react';
import { fetchMeta, fetchTrips, type Meta, type TimeRange, type Trips } from './api';
import { MapView } from './MapView';
import { dayRange, describe } from './time';
import { TimeControls } from './TimeControls';

const count = new Intl.NumberFormat('en-US');

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [range, setRange] = useState<TimeRange | null>(null);
  const [zoom, setZoom] = useState(12);
  const [showAll, setShowAll] = useState(false);
  const [trips, setTrips] = useState<Trips | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchMeta().then(
      (loaded) => {
        setMeta(loaded);
        setRange(dayRange(loaded.initialDay));
      },
      (reason: Error) => setError(`Cannot load the dataset: ${reason.message}`),
    );
  }, []);

  // Zooming only matters while trips are hidden, or could become hidden.
  const detail = showAll ? undefined : zoom;
  useEffect(() => {
    if (!range) return;
    const controller = new AbortController();
    setBusy(true);
    fetchTrips(range, detail, controller.signal).then(
      (loaded) => {
        setTrips(loaded);
        setError(null);
        setBusy(false);
      },
      (reason: Error) => {
        if (controller.signal.aborted) return; // a newer query replaced this one
        setTrips(null);
        setError(reason.message);
        setBusy(false);
      },
    );
    return () => controller.abort();
  }, [range, detail]);

  const hidden = trips !== null && trips.drawn < trips.total;
  return (
    <div className="app">
      <header>
        <h1>TaxiVis</h1>
        {range && <TimeControls range={range} onChange={setRange} />}
        {meta && <span className="dataset">{count.format(meta.trips)} trips · {meta.years.join(', ')}</span>}
      </header>
      <main aria-busy={busy}>
        <MapView trips={trips} zoom={zoom} onZoom={setZoom} />
        {error && <div className="notice error" role="alert">{error}</div>}
        {!error && !busy && trips?.total === 0 && <div className="notice">No trips in this time range</div>}
        <div className="legend"><i className="pickup" /> Pickup <i className="dropoff" /> Dropoff</div>
        {trips && (
          <div className="status" data-testid="status">
            {hidden ? `Showing ${count.format(trips.drawn)} of ${count.format(trips.total)} trips` : `${count.format(trips.total)} trips`}
            {(hidden || showAll) && (
              <button type="button" onClick={() => setShowAll(!showAll)}>{showAll ? 'Thin out' : 'Show all'}</button>
            )}
          </div>
        )}
      </main>
      {range && <footer>{describe(range)} · New York time</footer>}
    </div>
  );
}
