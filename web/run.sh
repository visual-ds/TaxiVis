#!/bin/sh
# Build what is missing or out of date and open TaxiVis Web on this computer.
#   web/run.sh [DATA.kdtrip] [server options, e.g. --port 9000]
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
data="$root/data/nytaxi_2009_2011_2012_sampled_24.kdtrip"
[ -f "$data" ] || data="$root/data/sample_merged_1.kdtrip"
case "${1:-}" in ''|-*) ;; *) data=$1; shift ;; esac
# A file named ..._sampled_24.kdtrip keeps one trip in 24.
sample=
case "$data" in *_sampled_[0-9]*) rate=${data##*_sampled_}; sample="--sample ${rate%%.*}" ;; esac

[ -f "$root/build/CMakeCache.txt" ] || cmake -S "$root" -B "$root/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=/opt/homebrew/opt/qt
cmake --build "$root/build" --target taxivis_server -j4
(cd "$root/web/client" && { [ -d node_modules ] || npm ci; } && npm run build)
exec "$root/build/web/server/taxivis_server" "$data" --client "$root/web/client/dist" \
    --neighborhoods "$root/data/neighborhoods.txt" --streets "$root/data/manhattan_with_weights.txt" \
    --weather "$root/data/weather_central_park.csv" $sample "$@"
