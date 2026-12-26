#!/usr/bin/env python3
"""Trip records of the TLC since 2016, which say the taxi zone a trip starts and ends in and no longer where.

    tlc_zones.py zones taxi_zones.zip ZONES.txt POINTS.txt
    tlc_zones.py trips POINTS.txt OUT.bin [--sample RATE] [--day YYYY-MM-DD] FILE.parquet...

`zones` turns the TLC's shapefile of taxi zones into two files: their outlines, in the format of
data/neighborhoods.txt, in the order of their LocationID (the first is zone 1); and a point inside each one,
as "LocationID longitude latitude borough: name" lines.

`trips` writes the trips of monthly files of yellow taxis and of high-volume for-hire vehicles (Uber, Lyft) as
the records build_kdtrip takes. A trip is placed at the points of its zones: the data does not say more, so
nothing drawn from these records should show positions within a zone. With --sample, one trip in RATE is
kept of each file, taken in order of pickup, which is the sample the web server's --sample assumes. With
--day, only the trips picked up that day are looked at, for a small file to test with.

It needs the Python package duckdb, to read Parquet. Times in the files are New York wall-clock times.
"""
import math
import struct
import sys
import zipfile

# ---- The zones

# NAD83 / New York Long Island, in US survey feet (EPSG:2263): a Lambert conformal conic projection with two
# standard parallels, as the .prj of the shapefile says. Formulas of Snyder, Map Projections: A Working Manual.
FOOT = 0.3048006096012192
A, F = 6378137.0, 1 / 298.257222101
E = math.sqrt(2 * F - F * F)
PHI1, PHI2, PHI0, LAMBDA0 = (math.radians(degrees) for degrees in (41 + 2 / 60, 40 + 40 / 60, 40 + 10 / 60, -74.0))
EASTING = 984250.0 * FOOT


def _m(phi):
    return math.cos(phi) / math.sqrt(1 - (E * math.sin(phi)) ** 2)


def _t(phi):
    return math.tan(math.pi / 4 - phi / 2) / ((1 - E * math.sin(phi)) / (1 + E * math.sin(phi))) ** (E / 2)


N = (math.log(_m(PHI1)) - math.log(_m(PHI2))) / (math.log(_t(PHI1)) - math.log(_t(PHI2)))
BIG_F = _m(PHI1) / (N * _t(PHI1) ** N)
RHO0 = A * BIG_F * _t(PHI0) ** N


def to_degrees(x, y):
    """Longitude and latitude of a point of the shapefile, in feet."""
    east, north = x * FOOT - EASTING, y * FOOT
    rho = math.copysign(math.hypot(east, RHO0 - north), N)
    t = (rho / (A * BIG_F)) ** (1 / N)
    phi = math.pi / 2 - 2 * math.atan(t)
    for _ in range(8):
        phi = math.pi / 2 - 2 * math.atan(t * ((1 - E * math.sin(phi)) / (1 + E * math.sin(phi))) ** (E / 2))
    return math.degrees(math.atan2(east, RHO0 - north) / N + LAMBDA0), math.degrees(phi)


def area(ring):
    """Signed: positive when the ring turns clockwise, as the outer rings of a shapefile do."""
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / -2


def inside(rings, x, y):
    """Even-odd rule over all the rings, as the queries apply it to each outline."""
    crossings = 0
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < x1 + (x2 - x1) * (y - y1) / (y2 - y1):
                crossings += 1
    return crossings % 2 == 1


def point_inside(rings):
    """A point well inside a shape: the middle of its widest stretch along a line through its largest ring."""
    largest = max(rings, key=lambda ring: abs(area(ring)))
    ys = [y for _, y in largest]
    best = None
    for share in (0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8):
        y = min(ys) + (max(ys) - min(ys)) * share
        xs = sorted(x1 + (x2 - x1) * (y - y1) / (y2 - y1) for ring in rings
                    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]) if (y1 > y) != (y2 > y))
        for left, right in zip(xs[::2], xs[1::2]):
            if best is None or right - left > best[0]:
                best = (right - left, (left + right) / 2, y)
        if best and best[0] > 0.25 * (max(x for x, _ in largest) - min(x for x, _ in largest)):
            break
    return best[1], best[2]


def simplified(ring, tolerance):
    """Douglas and Peucker's: the points of a closed ring that keep it within a tolerance of itself."""
    def keep(points):
        if len(points) < 3:
            return points
        (x1, y1), (x2, y2) = points[0], points[-1]
        length = math.hypot(x2 - x1, y2 - y1) or 1e-12
        far, at = max((abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / length, i) for i, (x, y) in enumerate(points[1:-1], 1))
        if far <= tolerance:
            return [points[0], points[-1]]
        return keep(points[:at + 1])[:-1] + keep(points[at:])
    # A ring has no ends: cut it at the point furthest from its first.
    far = max(range(len(ring)), key=lambda i: math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]))
    return keep(ring[:far + 1])[:-1] + keep(ring[far:] + ring[:1])[:-1]


def read_zones(archive):
    """The zones of the shapefile by LocationID: name, borough and rings, in feet."""
    with zipfile.ZipFile(archive) as files:
        part = {name.rsplit('.', 1)[-1]: files.read(name) for name in files.namelist() if '.' in name}
    dbf, shp = part['dbf'], part['shp']
    count, header, size = struct.unpack('<IHH', dbf[4:12])
    fields, at, offset = [], 32, 1
    while dbf[at] != 0x0D:
        fields.append((dbf[at:at + 11].split(b'\0')[0].decode(), offset, dbf[at + 16]))
        offset += dbf[at + 16]
        at += 32
    rows = []
    for i in range(count):
        row = dbf[header + i * size:header + (i + 1) * size]
        rows.append({name: row[start:start + length].decode('latin-1').strip() for name, start, length in fields})
    shapes, at = [], 100
    while at < len(shp):
        length = struct.unpack('>i', shp[at + 4:at + 8])[0] * 2
        record = shp[at + 8:at + 8 + length]
        at += 8 + length
        if struct.unpack('<i', record[:4])[0] != 5:
            raise SystemExit('the shapefile has shapes that are not polygons')
        parts, points = struct.unpack('<2i', record[36:44])
        starts = list(struct.unpack(f'<{parts}i', record[44:44 + 4 * parts])) + [points]
        xy = struct.unpack(f'<{2 * points}d', record[44 + 4 * parts:44 + 4 * parts + 16 * points])
        rings = [[(xy[2 * i], xy[2 * i + 1]) for i in range(first, last - 1)] for first, last in zip(starts, starts[1:])]  # the last point repeats the first
        shapes.append(rings)
    # The file numbers the three islands of zone 103 as 103, 104 and 105, and the two parts of Corona as 56 and
    # 57, though it gives some of them the LocationID of another: its own order is the one the trips use.
    return {int(row['OBJECTID']): (row['zone'], row['borough'], rings) for row, rings in zip(rows, shapes)}


def write_zones(archive, outlines, points, tolerance=15.0):
    zones = read_zones(archive)
    if sorted(zones) != list(range(1, len(zones) + 1)):
        raise SystemExit('the zones are not numbered from 1 on')
    named = {}
    for number, (name, _, _) in zones.items():
        named.setdefault(name, []).append(number)
    kept, places = {}, {}
    for number in sorted(zones):
        name, borough, rings = zones[number]
        outer = [ring for ring in rings if area(ring) > 0]  # a hole is another zone's, or water
        slim = [ring for ring in (simplified(ring, tolerance) for ring in outer) if len(ring) >= 3]
        kept[number] = (name if len(named[name]) == 1 else f'{name} ({number})', borough, slim)
        places[number] = point_inside(slim)
    # A trip is found again by the point of its zone: that point has to be in its own outline, and in no other.
    for number in sorted(kept):
        holding = [other for other in sorted(kept) if inside(kept[other][2], *places[number])]
        if holding != [number]:
            raise SystemExit(f'the point of zone {number} falls in the zones {holding}')
    with open(outlines, 'w') as out:
        out.write(f'{len(kept)}\n')
        for number in sorted(kept):
            name, _, rings = kept[number]
            out.write(f'{name}\n{len(rings)}\n')
            for ring in rings:
                out.write(f'{len(ring)}\n')
                for x, y in ring:
                    out.write('%.6f %.6f\n' % to_degrees(x, y))
    with open(points, 'w') as out:
        for number in sorted(kept):
            name, borough, _ = kept[number]
            out.write('%d %.6f %.6f %s: %s\n' % (number, *to_degrees(*places[number]), borough, name))
    print(f'{len(kept)} zones, {sum(len(ring) for _, _, rings in kept.values() for ring in rings)} points of outline')


# ---- The trips

RECORD = struct.Struct('<II4f4I7H2B')  # KdTrip::Trip, 56 bytes
YELLOW, UBER, LYFT, OTHER = 1, 2, 3, 4  # the service of a trip, in its first extra field
SERVICES = {'HV0003': UBER, 'HV0005': LYFT}


def read_points(file):
    places = {}
    with open(file) as lines:
        for line in lines:
            number, lon, lat = line.split()[:3]
            places[int(number)] = (float(lon), float(lat))
    return places


def trips_query(con, file, rate, day=None):
    """The trips of a file, one in `rate` in order of pickup, as the values of a record."""
    columns = {name.lower(): name for name, *_ in con.execute(f"DESCRIBE SELECT * FROM read_parquet('{file}')").fetchall()}
    has = lambda name: name in columns  # noqa: E731
    cents = lambda name: f'CAST(least(65535, greatest(0, round(coalesce({columns[name]}, 0) * 100))) AS INTEGER)' if has(name) else '0'  # noqa: E731
    if has('tpep_pickup_datetime'):
        pickup, dropoff = 'tpep_pickup_datetime', 'tpep_dropoff_datetime'
        values = {
            'service': str(YELLOW), 'miles': 'trip_distance', 'fare': cents('fare_amount'), 'surcharge': cents('extra'), 'tax': cents('mta_tax'),
            'tip': cents('tip_amount'), 'tolls': cents('tolls_amount'), 'payment': 'CAST(least(255, greatest(0, coalesce(payment_type, 0))) AS INTEGER)',
            'passengers': 'CAST(least(255, greatest(0, coalesce(passenger_count, 0))) AS INTEGER)',
        }
    elif has('hvfhs_license_num'):
        pickup, dropoff = 'pickup_datetime', 'dropoff_datetime'
        service = ' '.join(f"WHEN '{code}' THEN {number}" for code, number in SERVICES.items())
        # Paid in the application, which is by card; the files do not say how many rode.
        values = {
            'service': f'CASE hvfhs_license_num {service} ELSE {OTHER} END', 'miles': 'trip_miles', 'fare': cents('base_passenger_fare'), 'surcharge': '0',
            'tax': cents('sales_tax'), 'tip': cents('tips'), 'tolls': cents('tolls'), 'payment': '1', 'passengers': '0',
        }
    else:
        raise SystemExit(f'{file} is neither of yellow taxis nor of high-volume for-hire vehicles')
    local = lambda column: f"CAST(epoch(timezone('America/New_York', {column})) AS BIGINT)"  # noqa: E731
    return f"""
        WITH trips AS (
            SELECT {local(pickup)} AS pickup, {local(dropoff)} AS dropoff, coalesce(PULocationID, 0) AS start, coalesce(DOLocationID, 0) AS finish,
                   {values['service']} AS service, {cents('cbd_congestion_fee')} AS fee, {cents('congestion_surcharge')} AS congestion,
                   CAST(least(65535, greatest(0, round(coalesce({values['miles']}, 0) * 100))) AS INTEGER) AS distance,
                   {values['fare']} AS fare, {values['surcharge']} AS surcharge, {values['tax']} AS tax, {values['tip']} AS tip, {values['tolls']} AS tolls,
                   {values['payment']} AS payment, {values['passengers']} AS passengers,
                   row_number() OVER (ORDER BY {pickup}, {dropoff}, PULocationID, DOLocationID) AS position
            FROM read_parquet('{file}')
            -- Within the month of the file, give or take a day, and ending within a day of starting: the rest are broken records.
            WHERE {pickup} IS NOT NULL AND {dropoff} IS NOT NULL AND {dropoff} >= {pickup} AND {dropoff} < {pickup} + INTERVAL 1 DAY
              AND {pickup} >= (SELECT date_trunc('month', median({pickup})) - INTERVAL 1 DAY FROM read_parquet('{file}'))
              AND {pickup} < (SELECT date_trunc('month', median({pickup})) + INTERVAL 1 MONTH + INTERVAL 1 DAY FROM read_parquet('{file}'))
              {f"AND CAST({pickup} AS DATE) = DATE '{day}'" if day else ''}
        )
        SELECT pickup, dropoff, start, finish, service, fee, congestion, distance, fare, surcharge, tax, tip, tolls, payment, passengers
        FROM trips WHERE position % {rate} = {rate // 2} ORDER BY position"""


def write_trips(points, out, rate, files, day=None):
    import duckdb
    places = read_points(points)
    nowhere = (0.0, 0.0)  # zones without an outline: unknown, and outside the city
    con = duckdb.connect()
    total = 0
    with open(out, 'wb') as records:
        for file in files:
            written = 0
            result = con.execute(trips_query(con, file, rate, day))
            while rows := result.fetchmany(100_000):
                block = bytearray()
                for pickup, dropoff, start, finish, service, fee, congestion, distance, fare, surcharge, tax, tip, tolls, payment, passengers in rows:
                    (lon1, lat1), (lon2, lat2) = places.get(start, nowhere), places.get(finish, nowhere)
                    block += RECORD.pack(pickup, dropoff, lon1, lat1, lon2, lat2, service, fee, congestion, start | finish << 16,
                                         0, distance, fare, surcharge, tax, tip, tolls, payment, passengers)
                records.write(block)
                written += len(rows)
            print(f'{file}: {written} trips')
            total += written
    print(f'{total} trips in {out}, one in {rate}')


if __name__ == '__main__':
    arguments = sys.argv[1:]
    if len(arguments) == 4 and arguments[0] == 'zones':
        write_zones(*arguments[1:])
    elif len(arguments) >= 4 and arguments[0] == 'trips':
        options = {'--sample': '1', '--day': None}
        for option in options:
            if option in arguments:
                at = arguments.index(option)
                options[option] = arguments[at + 1]
                del arguments[at:at + 2]
        if options['--day'] and not all(part.isdigit() for part in options['--day'].split('-')):
            raise SystemExit('--day takes a date like 2025-01-05')
        write_trips(arguments[1], arguments[2], int(options['--sample']), arguments[3:], options['--day'])
    else:
        raise SystemExit(__doc__)
