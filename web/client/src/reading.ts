// What a question in words is read as: a query, in the parts the page has. This file stands alone, with no
// imports: the page and the program that asks the language model (web/ask) both read it.

export const KINDS = ['dry', 'rain', 'snow', 'holiday'] as const;
export const ATTRIBUTES = ['fare', 'tip', 'distance', 'duration', 'passengers', 'card', 'service', 'fee'] as const;
export const VERSUS = ['keep', 'none', 'around', 'before', 'years', 'alike'] as const;
export const SHOWS = ['keep', 'why', 'unusual', 'similar', 'flows', 'histogram', 'scatter'] as const;
export const LAYERS = ['keep', 'trips', 'heat', 'neighborhoods'] as const;

/**
 * The query a question asks for. Every part can be kept as it is on screen. Nothing in it is an answer: the
 * page runs the query, and the numbers are the server's.
 */
export interface Reading {
  understood: string; // the query in a sentence, as it will be run
  time: {
    kind: 'keep' | 'range' | 'recurrent';
    start: string | null; // of a range: New York wall-clock time, "2012-10-29T00:00"
    end: string | null;
    years: number[] | null; // of a recurrent selection; none of the lists below means all of them
    months: number[] | null; // 1 to 12
    weekdays: number[] | null; // 0 for Monday to 6 for Sunday
    hours: number[] | null; // 0 to 23
    kinds: (typeof KINDS)[number][] | null; // only the days of these kinds
  };
  places: {
    kind: 'keep' | 'set';
    from: string[] | null; // neighborhoods the trips start in
    to: string[] | null; // and end in: with both, the trips from the ones to the others
    either: string[] | null; // neighborhoods the trips start or end in
  };
  filters: {
    kind: 'keep' | 'set';
    list: { attribute: (typeof ATTRIBUTES)[number]; min: number | null; max: number | null }[] | null;
  };
  versus: (typeof VERSUS)[number]; // what to compare the selection with, to tell what is usual
  show: (typeof SHOWS)[number]; // what to open beside the maps
  layer: (typeof LAYERS)[number]; // a layer of the map to turn on
  assumptions: { said: string; taken: string }[]; // words that could be read in several ways, and how they were
  cannot: string | null; // what the question asks that a query cannot say
}

/** What the model is told of the query on screen, to change it: no trips and no coordinates. */
export interface Current {
  time: { start: string; end: string } | { years: number[]; months: number[]; weekdays: number[]; hours: number[]; kinds: string[] };
  places: { from: string[]; to: string[]; either: string[]; drawn: number }; // by neighborhood; regions drawn by hand are only counted
  filters: { attribute: string; min?: number; max?: number }[];
  versus: string;
}

/** What it is told of the data. */
export interface Vocabulary {
  neighborhoods: string[];
  years: number[]; // with trips
  firstDay: string; // "2009-01-01"
  lastDay: string;
  cardTips: boolean; // the data tells card trips from cash ones
  weather: boolean; // and the days of rain and snow from the dry ones
  zones: boolean; // the trips are known by taxi zone: the neighborhoods are the zones, and nothing is known within one
  services: { id: number; name: string }[]; // of the trips, when the data has several: yellow taxis, Uber, Lyft
}

/** What the program that asks the model answers. */
export interface Asked {
  reading: Reading;
  model: string; // the one that read it
  usage: { input: number; output: number; cached: number }; // tokens
}
