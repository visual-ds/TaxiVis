"""Start the real server on a free port and exercise its HTTP API."""
import csv
import json
from datetime import datetime
from zoneinfo import ZoneInfo
import statistics
import struct
import subprocess
import sys
import urllib.error
import urllib.request

server, sample = sys.argv[1:]


def get(path, body=None):
    data = None if body is None else body if isinstance(body, bytes) else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url + path, data, {'Content-Type': 'application/json'}), timeout=20) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def trips(**request):
    status, body = get('/api/trips', request)
    assert status == 200, body
    total, drawn, estimate, margin = struct.unpack_from('<IIdd', body)
    assert len(body) == 24 + drawn * 16
    assert (estimate, margin) == (total, 0)                    # every trip is in the data: nothing to estimate
    values = struct.unpack_from(f'<{drawn * 4}f', body, 24)
    points = list(zip(values[::2], values[1::2]))
    return total, points[:drawn], points[drawn:]


import os
hoods = os.path.join(os.path.dirname(sample), 'neighborhoods.txt')
weather = os.path.join(os.path.dirname(sample), 'weather_central_park.csv')
streets = os.path.join(os.path.dirname(sample), 'manhattan_with_weights.txt')
fake_ask = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fake_ask.py')   # stands in for the language model
process = subprocess.Popen([server, sample, '--port', '0', '--neighborhoods', hoods, '--streets', streets, '--ask', fake_ask], stdout=subprocess.PIPE, text=True)
try:
    assert process.stdout.readline() == '10000 trips\n'
    assert process.stdout.readline() == '132 neighborhoods by 48 hours\n'   # the table of trips by neighborhood and hour
    url = process.stdout.readline().split()[1]
    assert url.startswith('http://127.0.0.1:')

    meta = json.loads(get('/api/meta')[1])
    assert meta == {'trips': 10000, 'initialDay': '2013-01-13', 'firstDay': '2013-01-13',
                    'lastDay': '2013-01-13', 'years': [2013], 'neighborhoods': True, 'streets': True,
                    'sampleRate': 1, 'cardTips': True, 'ask': True, 'zones': False, 'services': []}, meta

    # What each day of the year of the data was like: without the weather, only the holidays are of a kind.
    known = json.loads(get('/api/days')[1])
    assert known['weather'] is False and len(known['days']) == 365 and known['days'][12] == {'day': '2013-01-13'}
    assert known['days'][0] == {'day': '2013-01-01', 'kind': 'holiday', 'holiday': "New Year's Day"}
    assert [each['day'] for each in known['days'] if 'holiday' in each] == [
        '2013-01-01', '2013-01-21', '2013-02-18', '2013-05-27', '2013-07-04', '2013-09-02', '2013-10-14', '2013-11-11', '2013-11-28', '2013-12-25']

    day = {'start': '2013-01-13T00:00', 'end': '2013-01-14T00:00'}
    total, pickups, dropoffs = trips(**day)
    assert total == len(pickups) == 9795                      # same as the desktop application
    assert sum(-75 < lon < -73 and 40 < lat < 42 for lon, lat in pickups) > 9000
    assert trips(**day, zoom=12)[0] == 9795
    week = {'start': '2013-01-08T00:00:00', 'end': '2013-01-15T00:00:00'}
    assert trips(**week)[0] == len(trips(**week, zoom=10)[1])  # below the limit, nothing hidden

    midtown = [[40.75, -74.0], [40.75, -73.97], [40.77, -73.97], [40.77, -74.0]]
    total, pickups, _ = trips(**day, constraints=[{'pickup': midtown}])
    assert 0 < total < 9795 and all(40.75 <= lat <= 40.77 and -74.0 <= lon <= -73.97 for lon, lat in pickups)
    linked = trips(**day, constraints=[{'pickup': midtown, 'dropoff': midtown}])[0]
    either = trips(**day, constraints=[{'pickup': midtown}, {'dropoff': midtown}])[0]
    assert 0 < linked < total < either

    assert trips(start='1990-01-01T00:00', end='1990-01-02T00:00') == (0, [], [])
    for bad in [b'', b'[]', b'{', b'null', {}, {**day, 'start': 5}, {**day, 'start': 'yesterday'},
                {**day, 'start': '2013-13-01T00:00'}, {**day, 'end': '2013-01-14T00:00junk'},
                {'start': day['end'], 'end': day['start']}, {**day, 'zoom': 'x'}, {**day, 'constraints': 3},
                {**day, 'constraints': [{}]}, {**day, 'constraints': [{'pickup': [[1, 2]]}]},
                {**day, 'constraints': [{'pickup': [[1, 2, 3]] * 3}]}, {**day, 'constraints': [{'pickup': [[400, 0]] * 3}]}]:
        status, body = get('/api/trips', bad)
        assert status == 400 and json.loads(body)['error'], (bad, status, body)
    def aggregate(**request):
        status, body = get('/api/aggregate', {**day, **request})
        assert status == 200, body
        return json.loads(body)

    series = aggregate(plot='series', attribute='trips', bins=24)
    assert series['width'] == 3600 and series['end'] - series['start'] == 86400
    assert series['groups'][0]['margins'] == [0] * 24 and series['tips'] in ('card', 'all')
    assert [g['group'] for g in series['groups']] == [-1]
    assert len(series['groups'][0]['values']) == 24 and sum(series['groups'][0]['values']) == 9795
    regions = [{'pickup': midtown, 'group': 3}, {'dropoff': midtown, 'group': 1}, {'dropoff': midtown, 'group': 3}]
    series = aggregate(plot='series', attribute='trips', bins=1, constraints=regions)
    assert [g['group'] for g in series['groups']] == [1, 3] and series['groups'][1]['values'] == [either]
    bars = aggregate(plot='histogram', attribute='distance', bins=20)
    assert 0 <= bars['low'] < bars['high'] < 200 and 9700 < sum(bars['groups'][0]['values']) <= 9795
    points = aggregate(plot='scatter', x='distance', y='fare')
    assert points['total'] == points['drawn'] == len(points['groups'][0]['x']) == 9795
    assert points['xRange'] == [min(points['groups'][0]['x']), max(points['groups'][0]['x'])]
    nothing = {'start': '1990-01-01T00:00', 'end': '1990-01-01T00:00'}
    assert aggregate(plot='series', attribute='speed', bins=2, **nothing)['groups'][0]['values'] == [0, 0]
    assert aggregate(plot='histogram', attribute='tip', bins=2, **nothing)['groups'][0]['values'] == [0, 0]
    assert aggregate(plot='scatter', x='hour', y='speed', **nothing)['drawn'] == 0
    good = {**day, 'plot': 'series', 'attribute': 'trips', 'bins': 5}
    for bad in [day, {**good, 'plot': 'pie'}, {**good, 'attribute': 'x'}, {**good, 'bins': 0}, {**good, 'bins': 10001},
                {**good, 'bins': 'x'}, {**day, 'plot': 'series', 'attribute': 'trips'}, {**day, 'plot': 'scatter', 'x': 'fare'},
                {**good, 'constraints': [{'pickup': midtown, 'group': -1}]}]:
        status, body = get('/api/aggregate', bad)
        assert status == 400 and json.loads(body)['error'], (bad, status, body)
    # Several ranges: together, or one series for each.
    morning = {'start': '2013-01-13T08:00', 'end': '2013-01-13T08:59:59'}
    late = {'start': '2013-01-13T10:00', 'end': '2013-01-13T11:59:59'}
    each = [trips(**range_)[0] for range_ in (morning, late)]
    assert trips(ranges=[morning, late])[0] == trips(ranges=[late, morning, morning])[0] == sum(each) > 500
    assert trips(ranges=[morning] * 5000)[0] == each[0]
    both = {'ranges': [morning, late], 'plot': 'series', 'attribute': 'trips'}
    series = json.loads(get('/api/aggregate', {**both, 'bins': 12})[1])
    assert series['end'] - series['start'] == 4 * 3600 - 1 and sum(series['groups'][0]['values']) == sum(each)
    series = json.loads(get('/api/aggregate', {**both, 'bins': 2, 'compare': True})[1])
    assert series['end'] - series['start'] == 2 * 3600 - 1 and [g['group'] for g in series['groups']] == [1, 2]
    assert [sum(g['values']) for g in series['groups']] == each and series['groups'][0]['values'][1] < each[0] / 10

    status, body = get('/api/heatmap', {**day, 'ends': 'pickup', 'step': 4})
    assert status == 200 and struct.unpack_from('<IIdd', body) == (9795, 512, 9795, 0) and len(body) == 32 + 1024 + 512 * 512
    spot = struct.unpack_from('<d', body, 24)[0]               # trips of the busiest spot, a square of about 15 m
    assert 5 <= spot < 200 and spot == int(spot)
    pixels = body[1056:]
    assert sum(p < 230 for p in pixels) > 500 and pixels.count(255) > 100000
    for path, bad in [('trips', {'ranges': []}), ('trips', {'ranges': [{}]}), ('trips', {'ranges': [morning] * 5001}),
                      ('heatmap', day), ('heatmap', {**day, 'ends': 'x'}), ('heatmap', {**day, 'ends': 'pickup', 'step': 3}),
                      ('aggregate', {**both, 'bins': 2, 'compare': 1})]:
        assert get('/api/' + path, bad)[0] == 400, (path, str(bad)[:200])
    # Filters by attribute: all of them have to hold.
    cheap = {'attribute': 'fare', 'max': 10}
    short = {'attribute': 'duration', 'min': 5, 'max': 10}
    counts = [trips(**day, filters=f)[0] for f in ([cheap], [short], [cheap, short], [{'attribute': 'fare', 'min': 10.01}])]
    assert 0 < counts[2] < min(counts[:2]) and 9700 < counts[0] + counts[3] <= 9795, counts
    dear = {'attribute': 'fare', 'min': 30}
    assert trips(**day, filters=[cheap, dear])[0] == counts[0] + trips(**day, filters=[dear])[0] > counts[0]   # either range
    assert trips(**day, filters=[cheap, short, dear])[0] > counts[2]
    bars = aggregate(plot='histogram', attribute='fare', bins=4, filters=[cheap, short])
    assert bars['high'] <= 10 and sum(bars['groups'][0]['values']) == counts[2]
    status, body = get('/api/heatmap', {**day, 'ends': 'pickup', 'step': 4, 'filters': [cheap, short]})
    assert struct.unpack_from('<I', body)[0] == counts[2]
    for bad in [3, [{}], [{'attribute': 'speed'}], [{'attribute': 'fare', 'min': 'x'}]]:
        assert get('/api/trips', {**day, 'filters': bad})[0] == 400, bad
    # The export has a row for each selected trip, in order of pickup.
    status, body = get('/api/export', {**day, 'filters': [cheap, short]})
    lines = body.decode().splitlines()
    assert status == 200 and len(lines) == counts[2] + 1 and lines[0].startswith('id_taxi, payment_type, pickup_time,')
    rows = [line.split(',') for line in lines[1:]]
    assert all(len(row) == 15 and row[2].startswith('01/13/13 ') and int(row[9]) <= 1000 for row in rows)
    assert [row[2] for row in rows] == sorted(row[2] for row in rows)
    assert get('/api/export', {})[0] == 400
    # Neighborhoods: their outlines, and the trips of each.
    outlines = json.loads(get('/api/neighborhoods')[1])['features']
    assert len(outlines) == 132 and outlines[0]['id'] == 0 and outlines[0]['properties']['name'] == 'Annandale'
    assert outlines[0]['geometry']['coordinates'][0][0][0] == [-74.18556, 40.54188]
    by_end = {ends: json.loads(get('/api/neighborhoods', {**day, 'ends': ends})[1])['counts'] for ends in ('pickup', 'dropoff', 'either')}
    assert all(len(counts) == 132 for counts in by_end.values())
    assert 9000 < sum(by_end['pickup']) <= 9795 and 0 < sum(by_end['either']) < sum(by_end['dropoff']) <= 9795
    assert all(within <= picked for within, picked in zip(by_end['either'], by_end['pickup']))
    assert sum(json.loads(get('/api/neighborhoods', {**day, 'ends': 'pickup', 'filters': [cheap, short]})[1])['counts']) <= counts[2]
    assert get('/api/neighborhoods', day)[0] == 400
    busiest = by_end['pickup'].index(max(by_end['pickup']))
    going = json.loads(get('/api/neighborhoods', {**day, 'origin': busiest})[1])['counts']
    assert len(going) == 132 and 0.9 * by_end['pickup'][busiest] < sum(going) <= by_end['pickup'][busiest]
    assert going[busiest] == by_end['either'][busiest]         # those that stay in it
    assert get('/api/neighborhoods', {**day, 'origin': 132})[0] == 400
    plain = get('/api/heatmap', {**day, 'ends': 'pickup', 'step': 4})[1]
    relative = get('/api/heatmap', {**day, 'ends': 'pickup', 'step': 4, 'relative': True})[1]
    assert len(relative) == len(plain) and relative != plain and min(relative[1056:]) < 128
    assert struct.unpack_from('<d', relative, 24) == struct.unpack_from('<d', plain, 24)
    # From where to where: the trips of the selection between the neighborhoods with most of them, and everywhere else.
    flows = json.loads(get('/api/flows', day)[1])
    size = len(flows['places'])
    assert flows['trips'] == 9795 and size == 10 and len(flows['counts']) == 11 and all(len(row) == 11 for row in flows['counts'])
    assert sum(map(sum, flows['counts'])) == 9795 and flows['estimates'] == flows['counts'] and not any(map(any, flows['margins']))
    ends = [sum(flows['counts'][i]) + sum(row[i] for row in flows['counts']) for i in range(size)]
    assert ends == sorted(ends, reverse=True)                              # the busiest first
    for i, place in enumerate(flows['places']):                            # a row is its pickups, a column its dropoffs
        assert sum(flows['counts'][i]) == by_end['pickup'][place['place']] and sum(row[i] for row in flows['counts']) == by_end['dropoff'][place['place']]
        assert flows['counts'][i][i] == by_end['either'][place['place']] and place['name']
    few = json.loads(get('/api/flows', {**day, 'limit': 2})[1])
    assert [p['place'] for p in few['places']] == [p['place'] for p in flows['places'][:2]] and few['counts'][0][:2] == flows['counts'][0][:2]
    assert sum(map(sum, few['counts'])) == 9795 and few['counts'][2][2] > flows['counts'][10][10]
    inside = json.loads(get('/api/flows', {**day, 'constraints': [{'pickup': midtown}]})[1])
    assert inside['trips'] == trips(**day, constraints=[{'pickup': midtown}])[0] == sum(map(sum, inside['counts']))
    for bad in [{'limit': 0}, {'limit': 41}, {'constraints': 3}]:
        assert get('/api/flows', {**day, **bad})[0] == 400, bad
    # Trips by neighborhood and hour, from the table counted at the start: pickups by the hour they start in.
    both = {'start': '2013-01-13T00:00', 'end': '2013-01-15T00:00'}     # the two days of the table
    table = {ends: json.loads(get('/api/hours', {**both, 'ends': ends})[1]) for ends in ('pickup', 'dropoff')}
    assert table['pickup']['hours'] == 48 and len(table['pickup']['counts']) == 132 and len(table['pickup']['elsewhere']) == 48
    rows = list(csv.reader(get('/api/export', {'start': '2013-01-01T00:00', 'end': '2013-02-01T00:00'})[1].decode().splitlines()))[1:]
    for ends, column in (('pickup', 2), ('dropoff', 3)):               # against every trip, by the hour on its row
        by_hour = [0] * 48
        for row in rows:
            if row[2][:8] not in ('01/13/13', '01/14/13'):              # the table leaves out trips that start outside it
                continue
            if row[column][:8] in ('01/13/13', '01/14/13'):
                by_hour[(int(row[column][3:5]) - 13) * 24 + int(row[column][9:11])] += 1
        places = table[ends]['counts'] + [table[ends]['elsewhere']]
        assert [sum(place[hour] for place in places) for hour in range(48)] == by_hour, ends
        assert sum(by_hour) > 9700 and max(map(sum, table[ends]['counts'])) > 600
    # A neighborhood over those days has the trips a query finds there, when none of them ends later.
    there = json.loads(get('/api/neighborhoods', {**both, 'ends': 'pickup'})[1])['counts']
    assert [sum(place) for place in table['pickup']['counts']] == there
    one = json.loads(get('/api/hours', {'start': '2013-01-13T08:00', 'end': '2013-01-13T09:00', 'ends': 'pickup'})[1])
    assert one['hours'] == 1 and [place[0] for place in one['counts']] == [place[8] for place in table['pickup']['counts']]
    before = json.loads(get('/api/hours', {'start': '2012-06-01T00:00', 'end': '2012-06-01T03:00', 'ends': 'dropoff'})[1])
    assert before['elsewhere'] == [0, 0, 0] and not any(map(sum, before['counts']))   # outside the table there is nothing
    for bad in [{'ends': 'either'}, {'end': '2013-01-13T08:30'}, {'start': '2013-01-13T09:00', 'end': '2013-01-13T09:00'},
                {'start': '2011-01-01T00:00', 'end': '2013-01-13T09:00'}, {'ends': None}]:
        assert get('/api/hours', {'start': '2013-01-13T08:00', 'end': '2013-01-13T09:00', 'ends': 'pickup', **bad})[0] == 400, bad
    # Unusual stretches, from the same table: the morning against four stretches of the night stands out as busier.
    def span(first, last):
        return {'start': f'2013-01-13T{first:02d}:00', 'end': f'2013-01-13T{last:02d}:00'}

    night = [[span(h, h + 2)] for h in (2, 3, 4, 5)]
    status, body = get('/api/unusual', {**span(8, 10), 'ends': 'pickup', 'reference': night})
    found = json.loads(body)
    assert status == 200 and found['hours'] == 2 and found['clock'] is False and found['references'] == {'asked': 4, 'used': 4, 'needed': 4}
    assert 3 <= found['found'] == len(found['stretches']) <= 132
    away = [abs(each['trips'] - each['usual']['median']) for each in found['stretches']]
    assert away == sorted(away, reverse=True) and away[-1] >= 10            # the largest differences first, none of a handful
    for each in found['stretches']:
        assert each['ends'] == 'pickup' and each['trips'] > each['usual']['high'] and each['beyond'] > 6 and each['margin'] == 0
        assert found['start'] <= each['start'] < each['end'] <= found['start'] + 7200
        assert len(each['series']['values']) == len(each['series']['median']) == 2 and each['name']
    first = found['stretches'][0]
    by_hour = json.loads(get('/api/hours', {**span(8, 10), 'ends': 'pickup'})[1])['counts'][first['place']]
    assert first['series']['values'] == by_hour and first['trips'] == sum(by_hour[(first['start'] - found['start']) // 3600:(first['end'] - found['start']) // 3600])
    assert len(json.loads(get('/api/unusual', {**span(8, 10), 'ends': 'pickup', 'reference': night, 'limit': 1})[1])['stretches']) == 1
    both = json.loads(get('/api/unusual', {**span(8, 10), 'ends': 'either', 'reference': night})[1])
    assert {each['ends'] for each in both['stretches']} == {'pickup', 'dropoff'} and both['found'] > found['found']
    # Other days have no trips here, so nothing says what is usual; and a day without them all is no reference.
    weeks = [[{'start': f'2013-01-{day:02d}T00:00', 'end': f'2013-01-{day + 1:02d}T00:00'}] for day in (6, 20, 27)]
    alone = json.loads(get('/api/unusual', {**day, 'ends': 'pickup', 'reference': weeks})[1])
    assert alone['references'] == {'asked': 3, 'used': 0, 'needed': 4} and alone['stretches'] == [] and alone['found'] == 0
    # The clock went forward on March 10: its hours are not those of other weeks.
    spring = {'start': '2013-03-10T00:00', 'end': '2013-03-11T00:00'}
    assert json.loads(get('/api/unusual', {**spring, 'ends': 'pickup', 'reference': weeks})[1])['clock'] is True
    for bad in [{'reference': []}, {'reference': None}, {'ends': 'x'}, {'end': '2013-01-13T09:30'}, {'end': '2013-03-01T00:00'}, {'limit': 0},
                {'limit': 201}, {'reference': [[span(2, 4), span(3, 5)]]}]:
        assert get('/api/unusual', {**span(8, 10), 'ends': 'pickup', 'reference': night, **bad})[0] == 400, bad
    def ordinary(values):   # the median, and 3.5 robust deviations to each side
        middle = statistics.median(values)
        away = [abs(value - middle) for value in values]
        deviation = 1.4826 * statistics.median(away) or 1.2533 * sum(away) / len(away)
        return [middle, max(0, middle - 3.5 * deviation), middle + 3.5 * deviation]

    def near(a, b):
        return all(abs(x - y) < 1e-6 for x, y in zip(a, b))

    # Why a selection is as it is: the parts of it whose share of its trips is far from the usual one. The morning
    # against the night again: what is said of each part is what the query with that part added to it gives.
    ways = ['pickup', 'dropoff', 'time', 'card', 'distance', 'fare', 'duration', 'passengers']
    status, body = get('/api/why', {**span(8, 10), 'reference': night, 'by': ways})
    why = json.loads(body)
    assert status == 200 and why['references'] == {'asked': 4, 'used': 4, 'needed': 4}
    then = [trips(**each[0])[0] for each in night]
    assert why['trips'] == {'value': trips(**span(8, 10))[0], 'margin': 0, 'data': 1598}
    assert near([why['usual'][key] for key in ('median', 'low', 'high')], ordinary(then))
    assert [each['by'] for each in why['dimensions']] == ways
    by = {each['by']: each for each in why['dimensions']}
    assert all(each['times'] == 4 and each['looked'] >= each['found'] >= len(each['parts']) for each in why['dimensions'])
    assert by['time']['width'] == 300 and by['time']['found'] >= 1 and by['pickup']['found'] >= 3 and by['distance']['found'] >= 1
    def by_place(ends, when):
        return json.loads(get('/api/neighborhoods', {**when, 'ends': ends})[1])['counts']

    here = {ends: by_place(ends, span(8, 10)) for ends in ('pickup', 'dropoff')}
    there = {ends: [by_place(ends, each[0]) for each in night] for ends in ('pickup', 'dropoff')}
    for way in why['dimensions']:
        assert len(way['parts']) <= 4                                    # the largest, unless more are asked for
        for part in way['parts']:
            assert part['beyond'] > 5 and part['margin'] == 0 and abs(part['excess']) >= 10
            assert abs(part['share'] - part['trips'] / 1598) < 1e-9 and 0 <= part['usualShare']['low'] <= part['usualShare']['median'] <= part['usualShare']['high'] <= 1
            assert (part['excess'] > 0) == (part['share'] > part['usualShare']['median'])
            if 'filter' in part:                                         # limits a filter takes
                assert part['filter']['attribute'] == way['by'] and ('min' in part['filter'] or 'max' in part['filter'])
                assert part['trips'] == trips(**span(8, 10), filters=[part['filter']])[0]
                assert near([part['usual'][key] for key in ('median', 'low', 'high')], ordinary([trips(**each[0], filters=[part['filter']])[0] for each in night]))
            elif 'place' in part:                                        # a neighborhood, by its position among the outlines
                assert part['trips'] == here[way['by']][part['place']] and part['name'] == outlines[part['place']]['properties']['name']
                assert part['usual']['median'] == statistics.median(counts[part['place']] for counts in there[way['by']])
            else:                                                        # a time within the range: the trips that start and end in it
                clock = [datetime.fromtimestamp(part[key], ZoneInfo('America/New_York')).strftime('%Y-%m-%dT%H:%M') for key in ('start', 'end')]
                assert span(8, 10)['start'] <= clock[0] < clock[1] <= span(8, 10)['end'] and (part['end'] - part['start']) % 300 == 0
                assert part['trips'] == trips(start=clock[0], end=clock[1])[0]
    # Runs of the same attribute that are answers together do not overlap, and the largest excess comes first.
    for way in ('distance', 'fare', 'duration'):
        limits = sorted((part['filter'].get('min', -1), part['filter'].get('max', 1e9)) for part in by[way]['parts'])
        assert all(a[1] < b[0] for a, b in zip(limits, limits[1:])), limits
    assert [abs(part['excess']) for part in by['pickup']['parts']] == sorted((abs(part['excess']) for part in by['pickup']['parts']), reverse=True)
    more = json.loads(get('/api/why', {**span(8, 10), 'reference': night, 'by': ['pickup'], 'limit': 50})[1])['dimensions'][0]
    assert len(more['parts']) == more['found'] == by['pickup']['found'] and more['parts'][:4] == by['pickup']['parts']
    # Within regions and filters, the parts are of the trips they leave.
    inside = json.loads(get('/api/why', {**span(8, 10), 'reference': night, 'by': ['dropoff', 'fare'], 'constraints': [{'pickup': midtown}],
                                         'filters': [{'attribute': 'passengers', 'max': 2}]})[1])
    assert inside['trips']['data'] == trips(**span(8, 10), constraints=[{'pickup': midtown}], filters=[{'attribute': 'passengers', 'max': 2}])[0] < 1598
    # Too few times to compare with say nothing, of the whole or of its parts.
    few = json.loads(get('/api/why', {**span(8, 10), 'reference': night[:3], 'by': ways})[1])
    assert few['usual'] is None and few['references'] == {'asked': 3, 'used': 3, 'needed': 4} and all(each['parts'] == [] for each in few['dimensions'])
    for bad in [{'reference': []}, {'by': ['zone']}, {'by': 'time'}, {'limit': 0}, {'limit': 51}, {'ranges': [span(8, 9), span(9, 10)]},
                {'reference': [[span(2, 4), span(3, 5)]]}]:
        assert get('/api/why', {**span(8, 10), 'reference': night, 'by': ways, **bad})[0] == 400, bad
    assert get('/api/why', {**span(8, 10), 'reference': night})[0] == 400      # it has to say by what
    # A question in words goes to the program of --ask with the query on screen and what the data has, and its
    # answer comes back as it is. Here a program stands in for the one that asks a language model.
    on_screen = {'time': day, 'places': {'from': [], 'to': [], 'either': [], 'drawn': 0}, 'filters': [], 'versus': 'none'}
    status, body = get('/api/ask', {'question': ' busy evenings downtown? ', 'current': on_screen})
    read = json.loads(body)
    assert status == 200 and read['model'] == 'fake' and read['reading']['understood'] == 'You asked: busy evenings downtown?'
    assert read['given'] == {'question': ' busy evenings downtown? ', 'current': on_screen, 'data': {
        'neighborhoods': [each['properties']['name'] for each in outlines], 'years': [2013], 'firstDay': '2013-01-13', 'lastDay': '2013-01-13',
        'cardTips': True, 'weather': False, 'zones': False, 'services': []}}   # names and years: nothing of the trips
    assert json.loads(get('/api/ask', {'question': 'anything'})[1])['given']['current'] is None
    # The program's own error is passed on; what is not an answer, and a program that fails, are errors of the server's.
    assert get('/api/ask', {'question': 'please fail'}) == (502, b'{"error":"The language model could not be reached"}')
    assert get('/api/ask', {'question': 'garbage'}) == (502, b'{"error":"The program that reads questions gave no answer"}')
    for bad in [{}, {'question': 3}, {'question': '  '}, {'question': 'x' * 601}, {'question': 'x', 'current': 'here'},
                {'question': 'x', 'current': {'long': 'x' * 20001}}]:
        assert get('/api/ask', bad)[0] == 400, str(bad)[:80]
    # Days like a day, by the trips they have in common in each neighborhood and hour. The bundled trips have
    # hardly another day, so there is little to find; web_similar_check plants days to find.
    alike = json.loads(get('/api/similar', {**day, 'ends': 'pickup'})[1])
    assert alike['hours'] == 24 and len(alike['series']) == 24
    assert alike['trips'] == sum(alike['series']) == sum(sum(place[:24]) for place in table['pickup']['counts'] + [table['pickup']['elsewhere']])
    assert 0.5 < alike['ceiling'] < 1 and alike['looked'] == len(alike['days']) <= 1
    for each in alike['days']:                                           # the day after, with a handful of trips
        assert each['start'] == alike['start'] + 86400 and 0 <= each['alike'] < 0.05 and each['trips'] == sum(each['series']) < 100
    morning = json.loads(get('/api/similar', {**span(8, 10), 'ends': 'either', 'limit': 3})[1])
    assert morning['hours'] == 2 and morning['trips'] > 2 * 500 and all(each['start'] % 3600 == 0 for each in morning['days'])
    for bad in [{'ends': 'x'}, {'end': '2013-01-13T09:30'}, {'end': '2013-01-21T00:00'}, {'limit': 0}, {'limit': 101}, {'start': 5}]:
        assert get('/api/similar', {**span(8, 10), 'ends': 'pickup', **bad})[0] == 400, bad
    # Routes along the streets: each trip within its own times.
    morning = {'start': '2013-01-13T08:00', 'end': '2013-01-13T09:00'}
    status, body = get('/api/routes', morning)
    assert struct.unpack_from('<5I', body)[2] == struct.unpack_from('<5I', body)[3] > 150   # along the streets only, unless asked
    status, body = get('/api/routes', {**morning, 'straight': True})
    selected, looked, routed, along, points = struct.unpack_from('<5I', body)
    assert status == 200 and selected == looked == 263 and len(body) == 20 + routed * 4 + points * 12
    assert 150 < along < routed <= 263                         # most along the streets, the others straight
    sizes = struct.unpack_from(f'<{routed}I', body, 20)
    positions = struct.unpack_from(f'<{points * 2}f', body, 20 + routed * 4)
    times = struct.unpack_from(f'<{points}f', body, 20 + routed * 4 + points * 8)
    assert sum(sizes) == points and min(sizes) >= 2 and set(sizes[along:]) == {2}
    on_streets = sum(sizes[:along])
    assert all(-74.05 < lon < -73.9 for lon in positions[:on_streets * 2:2])
    assert all(40.69 < lat < 40.89 for lat in positions[1:on_streets * 2:2])
    # Trips from the airport, off the street map, go straight from there.
    jfk = [[40.652, -73.799], [40.652, -73.767], [40.637, -73.767], [40.637, -73.799]]
    assert struct.unpack_from('<5I', get('/api/routes', {**day, 'constraints': [{'pickup': jfk}]})[1])[2] == 0
    flown = get('/api/routes', {**day, 'constraints': [{'pickup': jfk}], 'straight': True})[1]
    selected_jfk, _, routed_jfk, along_jfk, points_jfk = struct.unpack_from('<5I', flown)
    assert selected_jfk > 20 and routed_jfk > selected_jfk * 0.9 and along_jfk == 0 and points_jfk == routed_jfk * 2
    first = struct.unpack_from('<2f', flown, 20 + routed_jfk * 4)
    assert -73.799 <= first[0] <= -73.767 and 40.637 <= first[1] <= 40.652
    at = 0
    for size in sizes:
        route = times[at:at + size]
        assert list(route) == sorted(route) and 0 <= route[0] < route[-1] <= 3600
        at += size
    assert struct.unpack_from('<5I', get('/api/routes', {**morning, 'limit': 20})[1])[:2] == (263, 20)
    for bad in [{}, {**morning, 'limit': 0}, {**morning, 'limit': 50001}, {**morning, 'limit': 'x'}, {**morning, 'straight': 1}]:
        assert get('/api/routes', bad)[0] == 400, bad
    # Payment: tips are recorded for card trips only, so that is where tips are averaged, unless asked.
    card, cash = ([{'attribute': 'card', 'min': 1}], [{'attribute': 'card', 'max': 0}])
    by_card, by_cash = trips(**day, filters=card)[0], trips(**day, filters=cash)[0]
    assert by_card + by_cash == 9795 and 4000 < by_card < 5500
    per_trip = {tips: aggregate(plot='series', attribute='tip_per_trip', bins=1, **({'tips': tips} if tips else {})) for tips in ('', 'card', 'all')}
    assert per_trip['']['tips'] == per_trip['card']['tips'] == 'card' and per_trip['all']['tips'] == 'all'
    of_card, of_all = per_trip['card']['groups'][0]['values'][0], per_trip['all']['groups'][0]['values'][0]
    assert per_trip['']['groups'][0]['values'][0] == of_card and 1.5 < of_card < 4
    assert -0.01 < of_all * 9795 - of_card * by_card < 60        # the same tips over all the trips, plus the odd cash tip
    assert sum(aggregate(plot='histogram', attribute='tip', bins=5)['groups'][0]['values']) == by_card
    assert sum(aggregate(plot='histogram', attribute='tip', bins=5, tips='all')['groups'][0]['values']) == 9795
    assert aggregate(plot='scatter', x='tip', y='fare')['total'] == by_card
    assert aggregate(plot='scatter', x='distance', y='fare')['total'] == 9795
    assert trips(**day, filters=[{'attribute': 'passengers', 'min': 5}])[0] == 1272 + 756   # five and six passengers
    assert get('/api/aggregate', {**day, 'plot': 'series', 'attribute': 'tip', 'bins': 1, 'tips': 'cash'})[0] == 400
    # What is usual: the same selection in other times, here the hour from 8 against five other hours of the morning.
    def hour(h):
        return {'start': f'2013-01-13T{h:02d}:00', 'end': f'2013-01-13T{h:02d}:59:59'}

    def by_quarter(h, **more):
        return json.loads(get('/api/aggregate', {**hour(h), 'plot': 'series', 'attribute': 'trips', 'bins': 4, **more})[1])

    others = [4, 5, 6, 7, 9]
    usual = by_quarter(8, reference=[[hour(h)] for h in others] + [[{'start': '1990-01-01T08:00', 'end': '1990-01-01T08:59:59'}]])
    assert usual['references'] == {'asked': 6, 'used': 5, 'needed': 4}   # the data has nothing of 1990
    assert usual['groups'][0]['values'] == by_quarter(8)['groups'][0]['values']
    seen = [by_quarter(h)['groups'][0]['values'] for h in others]

    assert ordinary([3, 3, 3, 3, 9]) == [3, 0, 3 + 3.5 * 1.2533 * 6 / 5]          # more than half are equal
    assert near(ordinary([400, 422, 441, 404, 449, 109, 421, 427]), [421.5, 325.50165, 517.49835])   # a storm among them
    for quarter in range(4):
        there = ordinary([values[quarter] for values in seen])
        assert near([usual['groups'][0]['usual'][key][quarter] for key in ('median', 'low', 'high')], there)
    grouped = by_quarter(8, constraints=regions, reference=[[hour(h)] for h in others])
    assert [g['group'] for g in grouped['groups']] == [1, 3] and all(len(g['usual']['median']) == 4 for g in grouped['groups'])
    few = by_quarter(8, reference=[[hour(4)], [hour(5)], [hour(6)]])   # three periods do not say what is usual
    assert few['references'] == {'asked': 3, 'used': 3, 'needed': 4} and few['groups'][0]['usual']['median'] == [None] * 4
    fares = json.loads(get('/api/aggregate', {**hour(8), 'plot': 'series', 'attribute': 'fare_per_trip', 'bins': 1,
                                              'reference': [[hour(h)] for h in others]})[1])['groups'][0]
    assert 0 <= fares['usual']['low'][0] < fares['usual']['median'][0] < fares['usual']['high'][0] and 5 < fares['usual']['median'][0] < 30
    places = json.loads(get('/api/neighborhoods', {**hour(8), 'ends': 'pickup', 'reference': [[hour(h)] for h in others]})[1])
    there = [json.loads(get('/api/neighborhoods', {**hour(h), 'ends': 'pickup'})[1])['counts'] for h in others]
    busy = places['counts'].index(max(places['counts']))
    assert places['references'] == {'asked': 5, 'used': 5, 'needed': 4}
    assert near([places['usual'][key][busy] for key in ('median', 'low', 'high')], ordinary([c[busy] for c in there]))
    assert 'usual' not in json.loads(get('/api/neighborhoods', {**hour(8), 'ends': 'pickup'})[1])
    for bad in [{'reference': 3}, {'reference': [[hour(4), hour(5)]]}, {'reference': [[hour(4)]], 'compare': True},
                {'reference': [[hour(4)]] * 33}]:
        assert get('/api/aggregate', {**hour(8), 'plot': 'series', 'attribute': 'trips', 'bins': 4, **bad})[0] == 400, bad
    assert get('/api/unknown')[0] == 404
    assert process.poll() is None
    exact = {'series': aggregate(plot='series', attribute='trips', bins=24, constraints=[{'pickup': midtown}]),
             'fares': aggregate(plot='series', attribute='fare_per_trip', bins=24, constraints=[{'pickup': midtown}]),
             'bars': aggregate(plot='histogram', attribute='distance', bins=10),
             'hoods': json.loads(get('/api/neighborhoods', {**day, 'ends': 'pickup'})[1])['counts'],
             'midtown': trips(**day, constraints=[{'pickup': midtown}])[0]}
finally:
    process.terminate()
    process.wait(10)

# The same file as a sample of one trip in 24: answers are estimates of the real trips, with the half of their 95% interval.
process = subprocess.Popen([server, sample, '--port', '0', '--neighborhoods', hoods, '--sample', '24', '--weather', weather], stdout=subprocess.PIPE, text=True)
try:
    process.stdout.readline()
    process.stdout.readline()
    url = process.stdout.readline().split()[1]
    assert json.loads(get('/api/meta')[1])['sampleRate'] == 24
    assert json.loads(get('/api/meta')[1])['ask'] is False and get('/api/ask', {'question': 'anything'})[0] == 404   # without a program, no questions
    # With the weather of Central Park, every day has a kind: a holiday, else snow, rain or dry.
    known = json.loads(get('/api/days')[1])
    assert known['weather'] is True and known['days'][12] == {'day': '2013-01-13', 'kind': 'dry', 'rain': 0, 'snow': 0, 'high': 10, 'low': 6.1}
    assert known['days'][0]['kind'] == 'holiday' and all('kind' in each for each in known['days'])
    january = [each['kind'] for each in known['days'][:31]]
    assert [january.count(kind) for kind in ('dry', 'rain', 'snow', 'holiday')] == [20, 8, 1, 2]

    def estimate(**request):
        return struct.unpack_from('<IIdd', get('/api/trips', {**day, 'zoom': 12, **request})[1])

    total, _, real, margin = estimate()
    assert (total, real) == (9795, 24 * 9795) and 0 < margin < 20      # every trip of the day: almost exact
    total, _, real, margin = estimate(constraints=[{'pickup': midtown}])
    usual = 24 * 1.96 * total ** 0.5                                   # what a random sample would give
    assert total == exact['midtown'] and real == 24 * total and 0.5 * usual < margin < usual
    sampled = struct.unpack_from('<IIddd', get('/api/heatmap', {**day, 'ends': 'pickup', 'step': 4})[1])
    assert sampled[2] == 24 * 9795 and sampled[4] == 24 * spot

    whole = aggregate(plot='series', attribute='trips', bins=24)['groups'][0]
    assert sum(whole['values']) == 24 * 9795 and all(0 < m < 20 for m in whole['margins'])
    series = aggregate(plot='series', attribute='trips', bins=24, constraints=[{'pickup': midtown}])['groups'][0]
    assert series['values'] == [24 * v for v in exact['series']['groups'][0]['values']]
    assert all(m > 15 for m in series['margins'])                      # even where no trip was seen
    assert max(series['margins']) > 500
    fares = aggregate(plot='series', attribute='fare_per_trip', bins=24, constraints=[{'pickup': midtown}])['groups'][0]
    assert fares['values'] == exact['fares']['groups'][0]['values']     # a mean is not scaled
    seen = exact['series']['groups'][0]['values']
    assert all((m is None) == (n < 10) for m, n in zip(fares['margins'], seen)) and any(m for m in fares['margins'])
    assert all(m is None or 0 < m < 40 for m in fares['margins'])
    bars = aggregate(plot='histogram', attribute='distance', bins=10)['groups'][0]
    assert bars['values'] == [24 * v for v in exact['bars']['groups'][0]['values']] and all(m > 0 for m in bars['margins'])
    places = json.loads(get('/api/neighborhoods', {**day, 'ends': 'pickup'})[1])
    assert places['counts'] == exact['hoods'] and places['estimates'] == [24 * n for n in exact['hoods']]
    assert all(m > 0 for m in places['margins']) and max(places['margins']) < 24 * 2 * max(exact['hoods']) ** 0.5
    assert get('/api/meta', None)[0] == 200 and process.poll() is None
    print('Server API passed')
finally:
    process.terminate()
    process.wait(10)

# Trips known by taxi zone: one day of yellow taxis, Uber and Lyft from the TLC's files of 2025, one trip in 60
# (src/preprocess/tlc_zones.py). Every trip is at the point of its zone, and the server says so.
zoned = os.path.join(os.path.dirname(sample), 'sample_zones_2025-01-05_sampled_60.kdtrip')
zones = os.path.join(os.path.dirname(sample), 'taxi_zones.txt')
points = os.path.join(os.path.dirname(sample), 'taxi_zone_points.txt')
process = subprocess.Popen([server, zoned, '--port', '0', '--neighborhoods', zones, '--zones', points, '--sample', '60'], stdout=subprocess.PIPE, text=True)
try:
    in_data = int(process.stdout.readline().split()[0])
    assert process.stdout.readline().startswith('263 neighborhoods by ')
    url = process.stdout.readline().split()[1]
    meta = json.loads(get('/api/meta')[1])
    assert meta['zones'] is True and meta['sampleRate'] == 60 and meta['cardTips'] is True and meta['streets'] is False and meta['trips'] == in_data
    assert meta['services'] == [{'id': 1, 'name': 'Yellow taxi'}, {'id': 2, 'name': 'Uber'}, {'id': 3, 'name': 'Lyft'}] and meta['years'] == [2025]
    outlines = json.loads(get('/api/neighborhoods')[1])['features']
    assert len(outlines) == 263 and outlines[131]['properties']['name'] == 'JFK Airport' and outlines[131]['properties']['borough'] == 'Queens'

    def holds(rings, lon, lat):                                          # even-odd, as the queries have it
        inside = False
        for ring in rings:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
                if (y1 > lat) != (y2 > lat) and lon < x1 + (x2 - x1) * (lat - y1) / (y2 - y1):
                    inside = not inside
        return inside

    for number, zone in enumerate(outlines):                             # the point of each zone is in it, and in no other
        lon, lat = zone['properties']['point']
        inside = [other for other, each in enumerate(outlines) if any(holds(polygon, lon, lat) for polygon in each['geometry']['coordinates'])]
        assert inside == [number], (zone['properties']['name'], inside)

    def count(**request):
        return struct.unpack_from('<IIdd', get('/api/trips', {'start': '2025-01-05T00:00', 'end': '2025-01-06T00:00', 'zoom': 12, **request})[1])[0]

    def only(attribute, **limits):
        return count(filters=[{'attribute': attribute, **limits}])

    total = count()
    assert 0.9 * in_data < total <= in_data
    by_service = [only('service', min=service, max=service) for service in (1, 2, 3)]
    assert sum(by_service) == total and all(by_service) and by_service[1] > by_service[2] > 0     # Uber has more trips than Lyft
    assert only('service', min=2) == by_service[1] + by_service[2] and only('service', max=1) == by_service[0]
    charged = only('fee', min=0.01)
    assert 0 < charged < total and charged + only('fee', max=0) == total  # the first day of the congestion fee: some paid it
    # A for-hire trip is paid in its application: none is paid in cash, and the taxis have both.
    assert count(filters=[{'attribute': 'service', 'min': 2}, {'attribute': 'card', 'max': 0}]) == 0
    assert 0 < count(filters=[{'attribute': 'service', 'max': 1}, {'attribute': 'card', 'max': 0}]) < by_service[0]
    # A zone as a region has the trips counted for that zone, as each of them is at its point.
    by_zone = json.loads(get('/api/neighborhoods', {'start': '2025-01-05T00:00', 'end': '2025-01-06T00:00', 'ends': 'pickup'})[1])['counts']
    busiest = by_zone.index(max(by_zone))
    ring = max((polygon[0] for polygon in outlines[busiest]['geometry']['coordinates']), key=len)
    assert count(constraints=[{'pickup': [[lat, lon] for lon, lat in ring]}]) == by_zone[busiest] > 0
    assert sum(by_zone) <= total                                         # trips of an unknown zone are in none
    # The services are one more way of telling trips apart to say why: the evening against four stretches of the day.
    evening = {'start': '2025-01-05T18:00', 'end': '2025-01-05T22:00'}
    others = [[{'start': f'2025-01-05T{hour:02d}:00', 'end': f'2025-01-05T{hour + 4:02d}:00'}] for hour in (2, 6, 10, 14)]
    status, body = get('/api/why', {**evening, 'reference': others, 'by': ['service', 'pickup', 'time']})
    why = json.loads(body)
    assert status == 200 and [each['by'] for each in why['dimensions']] == ['service', 'pickup', 'time'] and why['references']['used'] == 4
    for part in why['dimensions'][0]['parts']:
        assert part['filter']['attribute'] == 'service' and part['trips'] == 60 * count(**evening, filters=[part['filter']])
    assert get('/api/meta')[0] == 200 and process.poll() is None
finally:
    process.terminate()
    process.wait(10)

# The points have to be those of the outlines: the neighborhoods of the first data are not the zones.
wrong = subprocess.run([server, zoned, '--port', '0', '--neighborhoods', hoods, '--zones', points], capture_output=True, text=True, timeout=20)
assert wrong.returncode == 1 and 'the point of zone 1 is not in its outline' in wrong.stderr, wrong.stderr

# A rate under 1 makes no sense.
assert subprocess.run([server, sample, '--sample', '0.5'], capture_output=True).returncode == 2
