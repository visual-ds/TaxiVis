// The program the server runs for POST /api/ask: a question as JSON on its input, a reading as JSON on its output.
//
//   echo '{"question": "...", "current": {...}, "data": {...}}' | node ask.ts
//
// It always prints one JSON object: what readQuestion() answers, or {"error": "..."} with a status of 1.
import { text } from 'node:stream/consumers';
import { explain, readQuestion, type Question } from './read.ts';

try {
  const input = JSON.parse(await text(process.stdin)) as Question;
  if (typeof input.question !== 'string' || !input.question.trim() || !Array.isArray(input.data?.neighborhoods)) throw new Error('not a question');
  process.stdout.write(JSON.stringify(await readQuestion(input)));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: explain(error) }));
  process.exitCode = 1;
}
