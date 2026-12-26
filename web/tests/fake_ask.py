#!/usr/bin/env python3
"""Stands in for web/ask/ask.ts in the tests: reads a question as that program does and answers without a model.

What it answers depends on a word of the question: "fail" gives an error, "garbage" something that is not JSON,
and anything else a reading that keeps the query, with what the server handed over under "given".
"""
import json
import sys

given = json.load(sys.stdin)
question = given['question']
if 'fail' in question:
    print(json.dumps({'error': 'The language model could not be reached'}))
    sys.exit(1)
if 'garbage' in question:
    print('this is not an answer')
    sys.exit(0)
keep = {'kind': 'keep', 'start': None, 'end': None, 'years': None, 'months': None, 'weekdays': None, 'hours': None, 'kinds': None}
print(json.dumps({
    'reading': {
        'understood': f'You asked: {question.strip()}', 'time': keep,
        'places': {'kind': 'set', 'from': given['data']['neighborhoods'][:1], 'to': [], 'either': []},
        'filters': {'kind': 'keep', 'list': None}, 'versus': 'keep', 'show': 'keep', 'layer': 'keep', 'assumptions': [], 'cannot': None,
    },
    'model': 'fake', 'usage': {'input': 0, 'output': 0, 'cached': 0}, 'given': given,
}))
