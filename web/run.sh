#!/bin/sh
# Build what is missing or out of date and open TaxiVis Web on this computer.
#   web/run.sh [DATA.kdtrip] [server options, e.g. --port 9000]
# TAXIVIS_ASK=0 leaves out the questions in words, which are read by a language model outside this computer.
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
data="$root/data/nytaxi_2009_2011_2012_sampled_24.kdtrip"
[ -f "$data" ] || data="$root/data/sample_merged_1.kdtrip"
case "${1:-}" in ''|-*) ;; *) data=$1; shift ;; esac
# A file named ..._sampled_24.kdtrip keeps one trip in 24.
sample=
case "$data" in *_sampled_[0-9]*) rate=${data##*_sampled_}; sample="--sample ${rate%%.*}" ;; esac
# One named ..._zones... has trips known by taxi zone (src/preprocess/tlc_zones.py): the zones are its
# neighborhoods, and there are no streets to follow.
places="$root/data/neighborhoods.txt"
case "$data" in
    *_zones*) places="$root/data/taxi_zones.txt"; set -- "$@" --zones "$root/data/taxi_zone_points.txt" ;;
    *) set -- "$@" --streets "$root/data/manhattan_with_weights.txt" ;;
esac

[ -f "$root/build/CMakeCache.txt" ] || cmake -S "$root" -B "$root/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=/opt/homebrew/opt/qt
cmake --build "$root/build" --target taxivis_server -j4
(cd "$root/web/client" && { [ -d node_modules ] || npm ci; } && npm run build)
# Questions in words: the program that reads them needs a Node that runs TypeScript as it is (22.18 or later).
if [ "${TAXIVIS_ASK:-1}" != 0 ] && node -e 'process.exit(process.features.typescript ? 0 : 1)' 2>/dev/null; then
    (cd "$root/web/ask" && { [ -d node_modules ] || npm ci; })
    set -- "$@" --ask "$root/web/ask/ask.ts"
fi
exec "$root/build/web/server/taxivis_server" "$data" --client "$root/web/client/dist" \
    --neighborhoods "$places" --weather "$root/data/weather_central_park.csv" $sample "$@"
