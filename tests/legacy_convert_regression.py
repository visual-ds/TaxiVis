"""Downgrade current indexes to the legacy 40-byte-trip layout and convert them back."""
import pathlib
import random
import struct
import subprocess
import sys
import tempfile

builder, checker, converter = sys.argv[1:]
NODE, LEAF, LEGACY_LEAF = 12, 7 * 12, 4 * 12
EMPTY = 2**64 - 1


def run(args, code=0):
    result = subprocess.run([str(a) for a in args], text=True, capture_output=True, timeout=120)
    assert result.returncode == code, f'{args}: got {result.returncode}\n{result.stdout}{result.stderr}'
    return result


def trip(seed):
    # Nonzero, distinct tail values so that misplaced fields are detected.
    rng = random.Random(seed)
    return struct.pack('<IIffffIIIIHHHHHHHBB',
                       100 + rng.randrange(8), 200 + rng.randrange(8),
                       -74 + rng.randrange(8) / 10, 40 + rng.randrange(8) / 10,
                       -74 + rng.randrange(8) / 10, 40 + rng.randrange(8) / 10,
                       0, 0, 0, 0, rng.randrange(1, 9), 101, 102, 103, 104, 105, 106, 2, 3)


def downgrade(index):
    """Drop field1..field4 and shift child offsets, independently of the converter."""
    nodes, position = [], 0
    while position < len(index):
        child, = struct.unpack_from('<Q', index, position)
        nodes.append((position, child))
        position += LEAF if child == 0 else NODE
    offsets, position = {}, 0
    for old, child in nodes:
        offsets[old // NODE] = position // NODE
        position += LEGACY_LEAF if child == 0 else NODE
    legacy = bytearray()
    for old, child in nodes:
        if child == 0:
            record = index[old + 8:old + 8 + 56]
            legacy += bytes(8) + record[:24] + record[40:]
        else:
            legacy += struct.pack('<Q', child if child == EMPTY else offsets[child])
            legacy += index[old + 8:old + 12]
    return bytes(legacy)


with tempfile.TemporaryDirectory(prefix='taxivis-legacy-') as directory:
    root = pathlib.Path(directory)
    for name, records in [('single', [trip(0)]), ('identical', [trip(0)] * 64),
                          ('mixed', [trip(i) for i in range(512)])]:
        source, current = root / f'{name}.trip', root / f'{name}.kdtrip'
        legacy, converted = root / f'{name}-legacy.kdtrip', root / f'{name}-converted.kdtrip'
        source.write_bytes(b''.join(records))
        run([builder, source, current])
        content = downgrade(current.read_bytes())
        legacy.write_bytes(content)
        run([checker, legacy, 'validate'], code=1)
        run([converter, legacy, converted])
        assert legacy.read_bytes() == content, 'Converter modified input'
        assert converted.read_bytes() == current.read_bytes(), f'{name}: round trip differs'
        print(name, run([checker, converted, len(records)]).stdout.strip())

    # Rejected input must leave an existing output untouched and no temporary file.
    bad, output = root / 'bad.kdtrip', root / 'output.kdtrip'
    output.write_bytes(b'keep')
    malformed = [b'', b'x', content[:-1], content[:-NODE],
                 struct.pack('<QI', EMPTY, 0),
                 struct.pack('<Q', len(content)) + content[8:]]
    for data in malformed:
        bad.write_bytes(data)
        run([converter, bad, output], code=1)
        assert output.read_bytes() == b'keep'
        assert not (root / 'output.kdtrip.tmp').exists()
    run([converter, root / 'missing', output], code=1)
    run([converter], code=2)
    print(f'{len(malformed)} malformed inputs rejected cleanly')
