import { useContext } from 'react';
import type { References, Trips } from './api';
import { approx, Dataset, describeUsual, versus, type UsualValue } from './estimate';
import { changeOf, FAMILIES, judge, sideOf, type Checked } from './robust';
import { REFERENCES, type ReferenceKind } from './time';
import type { ViewState } from './view';

const count = new Intl.NumberFormat('en-US');

interface Props {
  view: ViewState;
  number: number | null; // of its map, when there are several
  trips: Trips | null;
  compared: { usual: UsualValue | null; references: References } | null; // against what is usual, once known
  comparing: boolean; // a single range, and other times chosen to compare it with
  nearby: Checked[] | 'asking' | null; // the same asked of queries a little different, once asked for
  note: string | null; // what the analyst wrote of this, in the history
  onNote: () => void; // to write it there
  onCheck: () => void;
  onWhy: () => void; // to see what the difference from usual is made of
  onChange: (patch: Partial<ViewState>) => void;
}

/**
 * What the selection amounts to: how many trips, how that compares with what is usual in the times chosen to
 * compare it with, and whether that holds a little way from the query.
 */
export function Summary({ view, number, trips, compared, comparing, nearby, note, onCheck, onChange, onNote, onWhy }: Props) {
  const { sampleRate, zones } = useContext(Dataset);
  const sampled = sampleRate > 1; // then what is shown are estimates of the real trips
  const hidden = !zones && trips !== null && trips.drawn < trips.total; // by zone, no trip is drawn
  const thin = (hidden || view.showAll) && (
    <button type="button" className="quiet" onClick={() => onChange({ showAll: !view.showAll })}>{view.showAll ? 'Thin out' : 'Show all'}</button>
  );
  const single = view.ranges.length === 1 && !view.recurrence;
  const title = REFERENCES.find((each) => each.kind === view.reference)!.title || 'Other times to compare this one with, to tell what is usual';
  return (
    <section className="panel summary-panel" aria-label="Summary">
      <h2>
        <span>Summary{number !== null && <span className="of">of map <b>{number}</b></span>}</span>
        <button type="button" className="quiet" disabled={!trips} title="Write what this shows, in the history of the analysis" onClick={onNote}>
          {note ? 'Edit the note' : 'Add a note'}
        </button>
      </h2>
      <div className="line">
        {!trips ? <strong>…</strong> : (
          <strong data-testid="status">
            {sampled ? `${approx(trips.estimate, trips.margin)} trips`
              : hidden ? `Showing ${count.format(trips.drawn)} of ${count.format(trips.total)} trips` : `${count.format(trips.total)} trips`}
          </strong>
        )}
        {!sampled && thin}
      </div>
      {sampled && trips && (
        <div className="line" title={`The data keeps one trip in ${sampleRate}, taken in order of pickup. Counts are estimates of all the trips, with the range that holds the real number 95 times in 100.`}>
          <span data-testid="sampled">
            {hidden ? `${count.format(trips.drawn)} of ${count.format(trips.total)} in the data drawn` : `${count.format(trips.total)} in the data, 1 in ${sampleRate}`}
          </span>
          {thin}
        </div>
      )}
      <label className="row" title={single ? title : 'Several times at once are not compared with others'}>
        Versus
        <select aria-label="Compare with" value={view.reference} disabled={!single} onChange={(e) => onChange({ reference: e.target.value as ReferenceKind })}>
          {REFERENCES.map((each) => <option key={each.kind} value={each.kind}>{each.label}</option>)}
        </select>
      </label>
      {comparing ? (
        <p
          className="against" data-testid="usual"
          title="Against the same selection in the times chosen under Versus. Their usual range is the median and 3.5 robust deviations to each side, so that an odd one among them does not widen it. Above or below is only said when the whole margin is outside that range."
        >
          {!compared || !trips ? '…'
            : !compared.usual ? (compared.references.asked ? `No usual value: ${compared.references.used} of ${compared.references.asked} times to compare with have trips`
              : `No usual value: the data has no ${REFERENCES.find((each) => each.kind === view.reference)!.label.toLowerCase()} to compare with`)
              : `${versus(trips.estimate, trips.margin, compared.usual).text} · usually ${describeUsual(compared.usual)}`}
        </p>
      ) : (
        <p className="against none">{single ? 'Choose other times to compare with, to tell what is usual.' : 'Several times at once are not compared with others.'}</p>
      )}
      {comparing && (
        <div className="asks">
          <button
            type="button" className="quiet" disabled={!compared?.usual || !trips} onClick={onWhy}
            title="Shows the parts of the selection that changed more, or less, than the whole: where, when and in which trips its difference from usual is"
          >
            Why?
          </button>
          {nearby === null && (
            <button
              type="button" className="quiet" disabled={!compared?.usual || !trips} onClick={onCheck}
              title="Asks the same of queries a little different: the regions moved or resized by a tenth, the hours a tenth earlier, later, longer and shorter, and the other times to compare with"
            >
              Does it hold nearby?
            </button>
          )}
        </div>
      )}
      {comparing && nearby !== null && (nearby === 'asking' ? <span className="holds">Asking the queries nearby…</span> : <Nearby results={nearby} />)}
      {note && <p className="noted" data-testid="noted" title="Your note of this step, in the history">{note}</p>}
    </section>
  );
}

/**
 * What the queries a little different from this one show: each a dot at how far it is from what is usual for
 * it, full when it is outside its usual range. Where the dots agree with the line of the query itself, what the
 * legend says does not hang on where a region or an hour ends.
 */
function Nearby({ results }: { results: Checked[] }) {
  const verdict = judge(results);
  const [itself, ...others] = results;
  const [wide, tall] = [180, 14];
  const x = (change: number) => 4 + ((Math.max(-1, Math.min(1, change)) + 1) / 2) * (wide - 8);
  const own = changeOf(itself);
  return (
    <div className="holds" data-holds={verdict.holds}>
      <p data-testid="holds">{verdict.text}</p>
      {FAMILIES.filter(({ family }) => others.some((each) => each.variant.family === family)).map(({ family, label }) => (
        <div key={family} className="row">
          {label}
          <svg viewBox={`0 0 ${wide} ${tall}`} width={wide} height={tall} role="img" aria-label={`${label}: nearby queries`}>
            <line x1={x(0)} x2={x(0)} y2={tall} className="usual" />
            {own !== null && <line x1={x(own)} x2={x(own)} y2={tall} className="itself" />}
            {others.filter((each) => each.variant.family === family).map((each) => {
              const [side, change] = [sideOf(each), changeOf(each)];
              if (side === null || change === null) return null;
              const percent = `${Math.round(100 * Math.abs(change))}%`;
              return (
                <circle key={each.variant.label} cx={x(change)} cy={tall / 2} r={3.2} data-side={side}>
                  <title>{`${each.variant.label}: ${side === 'within' ? 'within the usual range' : `${percent} ${side} usual`}`}</title>
                </circle>
              );
            })}
          </svg>
        </div>
      ))}
      <div className="row ends"><span /><span><span>−100%</span><span>usual</span><span>+100%</span></span></div>
    </div>
  );
}
