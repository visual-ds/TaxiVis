// Reads a question in words into a TaxiVis query, with Claude.
//
// Only the question, the query on screen (its time, the names of its neighborhoods, its filters) and what the
// data has (the names of the neighborhoods, the years) go to the model: no trips and no coordinates. What comes
// back is a query in the parts the page has, which the page checks and draws; the model gives no numbers.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { ATTRIBUTES, KINDS, LAYERS, SHOWS, VERSUS, type Asked, type Current, type Reading, type Vocabulary } from '../client/src/reading.ts';

/** What the server passes on: the question, the query on screen and what the data has. */
export interface Question {
  question: string;
  current: Current | null;
  data: Vocabulary;
}

// Every part has a place for "as it is" and for "not given", so that any question has an answer of this shape.
const ReadingSchema = z.object({
  understood: z.string(),
  time: z.object({
    kind: z.enum(['keep', 'range', 'recurrent']),
    start: z.string().nullable(),
    end: z.string().nullable(),
    years: z.array(z.int().min(1900).max(2200)).nullable(),
    months: z.array(z.int().min(1).max(12)).nullable(),
    weekdays: z.array(z.int().min(0).max(6)).nullable(),
    hours: z.array(z.int().min(0).max(23)).nullable(),
    kinds: z.array(z.enum(KINDS)).nullable(),
  }),
  places: z.object({
    kind: z.enum(['keep', 'set']),
    from: z.array(z.string()).nullable(),
    to: z.array(z.string()).nullable(),
    either: z.array(z.string()).nullable(),
  }),
  filters: z.object({
    kind: z.enum(['keep', 'set']),
    list: z.array(z.object({ attribute: z.enum(ATTRIBUTES), min: z.number().nullable(), max: z.number().nullable() })).nullable(),
  }),
  versus: z.enum(VERSUS),
  show: z.enum(SHOWS),
  layer: z.enum(LAYERS),
  assumptions: z.array(z.object({ said: z.string(), taken: z.string() })),
  cannot: z.string().nullable(),
}) satisfies z.ZodType<Reading>;

/** What the model is told once for a data set: it does not change from one question to the next, so it is cached. */
export function instructions(data: Vocabulary): string {
  return `You turn questions about New York City taxi trips into queries for TaxiVis, a visual analytics tool. An analyst types a question; you answer with the query that would show what they ask about. The tool runs the query and shows the trips, so you never answer the question itself and never give numbers: you only say which query to draw. The analyst sees your query drawn on the map and in the controls and can change it, so a close reading they can adjust is better than none.

The data has ${data.services.length ? `trips of ${data.services.map((each) => each.name).join(', ')} in` : 'yellow taxi trips of'} New York from ${data.firstDay} to ${data.lastDay}, in the years ${data.years.join(', ')}. All times are New York wall-clock time.${data.zones ? ' Each trip is known by the taxi zone it starts and ends in, not by the exact place: the neighborhoods below are those zones.' : ''}

A query has these parts. Each can be kept as it is on screen ("keep"), and you should keep every part the question does not speak of.

time
- "range": one stretch from "start" to "end", written like 2012-10-29T00:00. A whole day runs from 00:00 to 00:00 of the next day.
- "recurrent": the days that match lists of "years", "months" (1 to 12), "weekdays" (0 is Monday, 6 is Sunday) and "hours" (0 to 23, each the hour that starts then), and "kinds" of day${data.weather ? ' ("dry", "rain", "snow", "holiday": a day is one of them, a federal holiday whatever its weather)' : ' (only "holiday" is known here: the weather of the days is not)'}. An empty list means all of them, but give the years. Use it for "Friday evenings of 2012" or "rainy days in March"; use a range for one day or one stretch.
- When the question gives no year, use the year of the time on screen; when it gives no time at all, keep the time.

places
- "set" replaces the regions on the map with neighborhoods: "from" where trips start, "to" where they end, "either" for trips that start or end there. With both "from" and "to", the query is the trips from the ones to the others. Empty lists mean the whole city.
- Name neighborhoods exactly as in this list, and no others:
${data.neighborhoods.join('; ')}
- A landmark, a street or an airport is the neighborhood that holds it. Say so under "assumptions".
- The analyst may have drawn regions by hand, which have no name: they are lost if you set the places, so keep the places unless the question is about where.

filters
- "set" replaces the filters with a list of limits on attributes of a trip: "fare" and "tip" in dollars, "distance" in miles, "duration" in whole minutes, "passengers"${data.cardTips ? ', and "card", which is 1 for trips paid by card and 0 for cash (card: min 1; cash: max 0)' : ''}${data.services.length ? `, "service", which is ${data.services.map((each) => `${each.id} for ${each.name}`).join(', ')} (one of them: min and max both its number)` : ''}${data.zones ? ', and "fee", the congestion fee the trip was charged, in dollars (charged: min 0.01; not charged: max 0)' : ''}. "min" and "max" are inclusive, so "under 20 minutes" is a max of 19 and "under 5 dollars" a max of 4.99; leave one null for no limit on that side. To add a limit to those on screen, repeat them in the list.

versus: what the selection is compared with to tell what is usual: "none", "around" (the same weekday and hours in the four weeks before and after), "before" (the eight weeks before), "years" (the same week of other years), "alike" (the nearest days of the same kind: dry, rain, snow or holiday). Only one stretch of time can be compared, not a recurrent selection. Questions like "is that unusual?" or "compared with a normal Monday" ask for it.

show: what to open beside the map: "why" (the parts of the selection that changed more or less than the whole: it needs a comparison, so set versus too unless there is one), "unusual" (the neighborhoods and hours far from usual on those days), "similar" (the days most like this one), "flows" (trips from each neighborhood to each other), "histogram", "scatter".

layer: a layer of the map to turn on: ${data.zones ? '"neighborhoods" (trips by zone); there are no points and no heat map, as the place within a zone is not known' : '"trips" (points), "heat" (a heat map), "neighborhoods" (trips by neighborhood)'}.

understood: one sentence that says the whole query as it will be run, in plain words, for the analyst to check.

assumptions: every word of the question that could be read in more than one way, with how you read it: "evening" as 5 PM to 8 PM, "long trips" as 10 miles or more, "Times Square" as the neighborhood it is in. The analyst sees them and corrects the query where they disagree, so list each choice you made for them rather than hiding it.

cannot: what the question asks that no query can say, in a short sentence, or null. Causes, events, forecasts and anything not about these trips go here. Still draw the part of the question a query can say.`;
}

/** The question, with the query it is asked of. */
export function asking({ question, current }: Question): string {
  return `The query on screen:\n${JSON.stringify(current ?? 'none yet')}\n\nThe question:\n${question}`;
}

export class NoReading extends Error {}

/** Thrown with what to tell the analyst when the model gives no reading. */
export async function readQuestion(input: Question, client = new Anthropic({ timeout: 60_000, maxRetries: 1 })): Promise<Asked> {
  const effort = (process.env.TAXIVIS_ASK_EFFORT ?? 'medium') as 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  // Output that never matches the schema is a stop of its own, which asking again can get past.
  for (let attempt = 0; ; ++attempt) {
    const response = await client.beta.messages.parse({
      model: process.env.TAXIVIS_ASK_MODEL ?? 'claude-opus-5-6',
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      // A request the model declines for policy reasons is tried on the fallback the API chooses for it.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: instructions(input.data), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: asking(input) }],
      output_config: { effort, format: betaZodOutputFormat(ReadingSchema) },
    });
    // For whoever runs the server: how each request ended and what it used, never what was asked.
    if (process.env.TAXIVIS_ASK_TRACE) console.error(`ask: ${response.model} ${response.stop_reason} ${JSON.stringify(response.usage)}`);
    if (response.stop_reason === 'end_turn' && response.parsed_output) {
      return {
        reading: response.parsed_output, model: response.model,
        usage: {
          input: response.usage.input_tokens, output: response.usage.output_tokens,
          cached: response.usage.cache_read_input_tokens ?? 0,
        },
      };
    }
    if (response.stop_reason === 'refusal') throw new NoReading('The language model declined to read that question');
    if (response.stop_reason === 'schema_enforcement_failed' && attempt === 0) continue;
    throw new NoReading(`The language model gave no query (${response.stop_reason ?? 'no reason given'})`);
  }
}

/** What to tell the analyst of an error from the model or on the way to it. */
export function explain(error: unknown): string {
  if (error instanceof NoReading) return error.message;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return 'The language model did not accept the credentials: sign in with `ant auth login` or set ANTHROPIC_API_KEY, and start the server again';
  }
  if (error instanceof Anthropic.RateLimitError) return 'The language model is busy: ask again in a moment';
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'The language model took too long to answer';
  if (error instanceof Anthropic.APIConnectionError) return 'The language model could not be reached';
  if (error instanceof Anthropic.APIError) return `The language model answered an error (${error.status ?? 'unknown'}): ${error.message}`;
  // Before any request: most often there are no credentials, which the client says in its own words.
  if (error instanceof Anthropic.AnthropicError) {
    return `The language model could not be asked. To sign in, run \`ant auth login\` or set ANTHROPIC_API_KEY, and start the server again. (${error.message})`;
  }
  return `The question could not be read: ${error instanceof Error ? error.message : String(error)}`;
}
