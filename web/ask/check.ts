// Checks the program that asks the model, without the model: a server here stands in for the API, says what it
// was sent and answers what the test tells it to.
//
//   node check.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import type { Reading } from '../client/src/reading.ts';
import { explain, readQuestion, type Question } from './read.ts';

const reading: Reading = {
  understood: 'Trips from JFK to Midtown on Fridays of 2012 with rain, from 5 PM to 8 PM, paid by card',
  time: { kind: 'recurrent', start: null, end: null, years: [2012], months: [], weekdays: [4], hours: [17, 18, 19], kinds: ['rain'] },
  places: { kind: 'set', from: ['JFK'], to: ['Midtown'], either: [] },
  filters: { kind: 'set', list: [{ attribute: 'card', min: 1, max: null }] },
  versus: 'keep', show: 'keep', layer: 'keep',
  assumptions: [{ said: 'evenings', taken: '5 PM to 8 PM' }],
  cannot: null,
};
const question: Question = {
  question: 'rainy Friday evenings of 2012 from JFK to Midtown, paid by card',
  current: { time: { start: '2012-10-29T00:00', end: '2012-10-30T00:00' }, places: { from: [], to: [], either: [], drawn: 1 }, filters: [], versus: 'around' },
  data: { neighborhoods: ['JFK', 'LGA', 'Midtown', 'Harlem'], years: [2009, 2011, 2012], firstDay: '2009-01-01', lastDay: '2012-12-31', cardTips: true, weather: true, zones: false, services: [] },
};
const message = (more: object) => ({
  id: 'msg_check', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_sequence: null,
  usage: { input_tokens: 40, output_tokens: 120, cache_creation_input_tokens: 0, cache_read_input_tokens: 900 }, ...more,
});
const read = message({ content: [{ type: 'text', text: JSON.stringify(reading) }], stop_reason: 'end_turn' });

// What the API was sent, and what it answers next: each a status and a body.
const sent: { request: IncomingMessage; body: Record<string, any> }[] = [];
let answers: [number, object][] = [];
const api = createServer(async (request, response) => {
  sent.push({ request, body: JSON.parse(await text(request)) });
  const [status, body] = answers.shift() ?? [500, { type: 'error', error: { type: 'api_error', message: 'nothing to answer' } }];
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
});
await new Promise<void>((listening) => api.listen(0, '127.0.0.1', listening));
const baseURL = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
const client = new Anthropic({ apiKey: 'check', baseURL, maxRetries: 0 });

try {
  // A reading comes back as the model gave it, with what it cost.
  answers = [[200, read]];
  assert.deepEqual(await readQuestion(question, client), { reading, model: 'claude-opus-5-6', usage: { input: 40, output: 120, cached: 900 } });
  const { request, body } = sent[0];
  assert.equal(request.method, 'POST');
  assert.match(request.url!, /^\/v1\/messages/);
  assert.match(String(request.headers['anthropic-beta']), /server-side-fallback-2026-07-01/);
  assert.equal(body.model, 'claude-opus-5-6');
  assert.equal(body.fallbacks, 'default');
  assert.deepEqual(body.thinking, { type: 'adaptive' });
  assert.equal(body.output_config.effort, 'medium');
  assert.equal(body.output_config.format.type, 'json_schema');
  // The schema has every part, and none can be left out.
  const { schema } = body.output_config.format;
  assert.deepEqual(Object.keys(schema.properties), ['understood', 'time', 'places', 'filters', 'versus', 'show', 'layer', 'assumptions', 'cannot']);
  assert.deepEqual(schema.required, Object.keys(schema.properties));
  assert.equal(schema.additionalProperties, false);
  // What does not change between questions is first, and marked to be cached; the question comes after it.
  assert.equal(body.system.length, 1);
  assert.deepEqual(body.system[0].cache_control, { type: 'ephemeral' });
  assert.match(body.system[0].text, /JFK; LGA; Midtown; Harlem/);
  assert.match(body.system[0].text, /2009, 2011, 2012/);
  assert.doesNotMatch(body.system[0].text, /rainy Friday/);
  assert.equal(body.messages.length, 1);
  assert.match(body.messages[0].content, /rainy Friday evenings of 2012 from JFK to Midtown/);
  assert.match(body.messages[0].content, /"drawn":1/);
  assert.doesNotMatch(body.system[0].text, /"service"|"fee"|taxi zone/); // this data has neither services nor zones
  // Nothing of the trips, and no coordinates, goes out.
  assert.doesNotMatch(JSON.stringify(body), /-7[34]\.\d{3}|4[01]\.\d{3}|"points"|pickup_l/);
  // The limits of the numbers are said in words the model reads, as the API takes no such keywords.
  assert.match(JSON.stringify(schema.properties.time.properties.hours), /minimum: 0, maximum: 23/);

  // Trips by zone, of several services: the model is told so, and of the filters that go with them.
  answers = [[200, read]];
  await readQuestion({ ...question, data: { ...question.data, zones: true, services: [{ id: 1, name: 'Yellow taxi' }, { id: 2, name: 'Uber' }, { id: 3, name: 'Lyft' }] } }, client);
  const zoned = sent.at(-1)!.body.system[0].text;
  assert.match(zoned, /trips of Yellow taxi, Uber, Lyft in New York/);
  assert.match(zoned, /known by the taxi zone it starts and ends in/);
  assert.match(zoned, /"service", which is 1 for Yellow taxi, 2 for Uber, 3 for Lyft/);
  assert.match(zoned, /"fee", the congestion fee the trip was charged/);
  assert.match(zoned, /there are no points and no heat map/);

  // Output that never matched the schema is asked for once more; a second time is given up.
  const failed = message({ content: [], stop_reason: 'schema_enforcement_failed' });
  answers = [[200, failed], [200, read]];
  assert.deepEqual((await readQuestion(question, client)).reading, reading);
  answers = [[200, failed], [200, failed]];
  await assert.rejects(readQuestion(question, client), /gave no query \(schema_enforcement_failed\)/);
  // A question the model declines, credentials it does not take, and a model that cannot be reached.
  answers = [[200, message({ content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: null, explanation: null } })]];
  await assert.rejects(readQuestion(question, client), /declined to read that question/);
  answers = [[401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }]];
  assert.match(explain(await readQuestion(question, client).catch((error) => error)), /did not accept the credentials.*ant auth login/);
  answers = [[429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }]];
  assert.match(explain(await readQuestion(question, client).catch((error) => error)), /busy/);
  const nowhere = new Anthropic({ apiKey: 'check', baseURL: 'http://127.0.0.1:1', maxRetries: 0 });
  assert.match(explain(await readQuestion(question, nowhere).catch((error) => error)), /could not be reached/);
  // A reading that is not of the shape asked for is not passed on.
  answers = [[200, message({ content: [{ type: 'text', text: JSON.stringify({ ...reading, versus: 'yesterday' }) }], stop_reason: 'end_turn' })]];
  assert.match(explain(await readQuestion(question, client).catch((error) => error)), /could not be (asked|read)/);

  // The program itself: JSON in, JSON out, and an error with a status of 1.
  const program = fileURLToPath(new URL('./ask.ts', import.meta.url));
  const run = (input: string, more: Record<string, string> = {}) => {
    const { ANTHROPIC_AUTH_TOKEN: _, ANTHROPIC_PROFILE: __, ...environment } = process.env;
    const result = spawnSync(process.execPath, [program], { input, encoding: 'utf8', env: { ...environment, ANTHROPIC_API_KEY: 'check', ANTHROPIC_BASE_URL: baseURL, ...more } });
    return { status: result.status, output: JSON.parse(result.stdout) };
  };
  // (spawnSync would stop this server from answering: the program is given a question it refuses before asking.)
  assert.deepEqual(run('{"question": "  ", "data": {"neighborhoods": []}}'), { status: 1, output: { error: 'The question could not be read: not a question' } });
  assert.equal(run('not json').status, 1);
  console.log('ask: the request, the reading and the errors are as expected');
} finally {
  api.close();
}
