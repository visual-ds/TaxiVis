# TaxiVis Web

Browser version of TaxiVis, for internal use. Progress: [PLAN-WEB.md](../PLAN-WEB.md).

    web/run.sh                      # then open http://127.0.0.1:8080
    web/run.sh other.kdtrip --port 9000

It needs Node.js and the build dependencies of the desktop application. The
server has no authentication and only listens on this computer. The base map
comes from OpenStreetMap, so it needs an internet connection. Questions in words
(see "Asking in words") go to a language model outside this computer, and only
when one is asked; `TAXIVIS_ASK=0 web/run.sh` leaves them out.


## The page

The page has three parts, by what each is for.

On the left, the query: Time, Regions, Filters and the switches of the Layers. It
never scrolls: its spacing follows the height of the window, the list of regions
takes the room that is left, and nothing in it moves when an option changes. It
fits windows from 700 pixels tall.

In the middle, the maps, each with its time series under it. Dragging across the
series queries that time; Hide gives its room to the map. A map carries a legend at
its top left, with a colour scale for every layer that is on and the choices that
change what the colours mean. Its numbers follow the data: the busiest neighborhood,
or the busiest spot of the heat map. The arrow at its corner folds it. Messages,
and how the drawing tool in hand works, appear at the foot of the map.

On the right, what was found, of the map in hand. First the summary: the trips of
the selection, the times to compare them with (Versus), how they stand against
what is usual there, and whether that holds nearby. Under it, in tabs with the
whole height for their rows: Unusual, where to look; Why, what the difference from
usual is made of; Similar days; Flows, from where to where; and the Histogram and
the Scatter plot of the trips. Findings, in
the bar at the top, puts all of it away and gives its room to the maps; each map
then says its trips in its title. History, beside it, shows in that place the
steps of the analysis so far. Ask opens a box for a question in words.

## Sampled data

A file named `..._sampled_24.kdtrip` keeps one trip in 24, taken in order of
pickup; `web/run.sh` then passes `--sample 24`. Counts and totals are shown as
estimates of all the trips, with the range that holds the real number 95 times in
100: "≈ 54,400 ± 2,100 trips". The whole city in a period is almost exact, because
such a sample fixes how many trips it keeps of any period; a region or a filter
brings a margin. Plots show it as a band or as a whisker on each bar. A mean of
fewer than 10 trips has no margin, and a neighborhood with fewer is hatched. How
often the margins hold is measured by `web_uncertainty_check DATA.kdtrip [DAYS]`.

Tips are only recorded for card trips, so tips per trip and per mile, the tip
histogram and scatter plots with tips use card trips only; "Card trips only" beside
the plot can be unchecked. The server tells card from cash by the data: the payment
code whose trips record tips.

## Compared with what is usual

"Versus", in the summary, compares the query with other times: the four weeks before
and the four after, the eight weeks before, the five nearest weeks of each other
year of the data, or the days like it (see "Why it is as it is"). They all keep the
weekday and the hours. The time series
then draws what is usual behind each line, a dashed median and a band, and the
summary says how far the selection is from it: "74% below usual · usually ≈
436,000 (376,000 to 496,000)". The Neighborhoods layer colours each one by that
difference, from brown for fewer trips to teal for more.

The usual range is the median of those times and 3.5 robust standard deviations
to each side, the limit of the modified z-score of Iglewicz and Hoaglin (*How to
Detect and Handle Outliers*, ASQC, 1993; see the
[NIST handbook](https://itl.nist.gov/div898/handbook/eda/section3/eda35h.htm)).
The deviation comes from the median distance to the median, so an odd week among
those compared does not widen the range. Fewer than four times with trips give no
usual value. A selection is only said to be above or below when its whole margin
is outside the range, and a neighborhood that usually has fewer than 10 trips in
the data is hatched instead of compared. `web_uncertainty_check` measures how
often an hour or a day of the data falls inside its own usual range: about 9 in 10
with the large dataset, holidays and storms included. A recurrent selection is
not compared, and neither are the heat map and the histogram yet.

## Does it hold nearby?

Where the regions and the hours of a query end is a choice, and so is what it is
compared with. "Does it hold nearby?", under what the summary says against usual,
asks the same of queries a tenth away: every region moved north, east, south and
west by a tenth of its shorter side, a tenth larger and a tenth smaller; the hours
a tenth earlier, later, longer and shorter; and the other two choices of Versus.
Each is compared with what is usual for it. The summary then says "Holds: all 12
nearby queries are also below usual, by 77% to 83%", or "Fragile: only 10 of the 11
nearby queries are also below usual. It changes with where the regions end", and
draws each nearby query as a dot at how far it is from usual, full when it is
outside its usual range, beside the line of the query itself. It takes about 0.2 s
with the large dataset, and is forgotten when the query changes
(`client/src/robust.ts`).

It matters: of 300 days of 2012, the trips of the whole city are outside their usual
range on 31, and on 18 of those some nearby query says they are not. Memorial Day
is 28% below the Mondays around it, and within the usual range of the same Mondays
of other years, which are Memorial Days too.

## What stands out

The Unusual tab, the first among what was found, says where to look: the neighborhoods and hours
of the day in view whose trips are far from what is usual, the largest differences
first. Each row has the neighborhood, the hours, its trips hour by hour over the
band of what is usual, the trips and what they usually are. Pointing at a row brings
out the neighborhood on the map; clicking it queries that neighborhood in those
hours, as a region compared with the same times as the list. The list is of the
whole days the query touches, so it stays while one of its rows is looked into, and
the next row replaces the region of the one before. It compares with the times
chosen under Versus, or with the weeks around when that is Nothing, and counts
pickups, dropoffs or both, as chosen in the region type.

It reads the table of trips by neighborhood and hour, so it is of every trip,
whatever the regions and filters, and takes 4 to 13 ms for a day. Every
neighborhood is looked at over every stretch of 1 to 24 hours; one stands out when
its trips are more than six ordinary deviations from their usual median, and
neighboring stretches on the same side are joined (`server/Unusual.hpp`). That limit
is high because so many stretches are looked at. `web_unusual_check [DATA.kdtrip
NEIGHBORHOODS.txt RATE]` measures what it means: of 400 made-up ordinary days none
gives a stretch; and of the 930 days of the large dataset, 56% give none and nine in
ten give three or fewer. It also says what a sample of one trip in 24 can show: a
neighborhood with 2,000 trips an hour that loses half of them from 4 to 8 PM is
found nine times in ten, one with 1,000 trips four times in ten, and one with 500
almost never. Days when the clock changes are not compared, nor more than 31 days.

## Days like this one

The Similar days tab lists the days of the data most like the day in view, by the
trips the two have in common: in every neighborhood and hour, the trips of the day
that has fewer there, over the average of both. A day with the same rhythm and half
the trips has two thirds in common; one with as many trips at other hours or in
other places has few. Each row draws that day's trips hour by hour over the shape
of the day in view, with its trips and how many more or fewer they are. Clicking a
row queries that day, and "Explore them" opens the day and the nine most alike side
by side, as heat maps with their plots together.

Counting leaves its mark: two samples of the very same day would not have every
trip in common. The mark on each bar says how much they would, so a day that
reaches it is as alike as the data can tell. An ordinary Tuesday reaches 99% of that
mark with other Tuesdays and Wednesdays; Christmas 2012 finds the Christmas days of
2011 and 2009; and the Monday of hurricane Sandy has no more than 59% in common with
any day, against a mark of 83%. Like the Unusual tab it is of every trip, whatever
the regions and filters, of the whole days the query touches, a week at most, and
takes 12 to 22 ms for a day (`server/Similar.hpp`). `web_similar_check [DATA.kdtrip
NEIGHBORHOODS.txt]` plants storm days among ordinary ones and checks that they find
each other and that the mark is right; with the large dataset, the day most like a
day is of its kind, weekday or weekend, for 98.8% of the days.

## From where to where

The Flows tab is a matrix of the trips of the selection from each neighborhood, in
rows, to each other, in columns, for the ten with most trips, and for everywhere
else in a last row and column: every trip is in one cell. The darker a cell, the
more trips, and each has its number; beside the matrix are the eight largest
flows, with their margins. Pointing at a cell brings out on the map where the
flow starts, in the blue of pickups, and where it ends, in the red of dropoffs.
Clicking it queries those trips, as two regions and the link between them; the
matrix stays whole, and the next cell replaces those regions. A cell of the
diagonal is of the trips that stay in a neighborhood.

The matrix is of the time and the filters, and of the regions drawn: with a pickup
region at an airport it says where those trips go. Regions add up, though, so
beside regions of the selection's own a flow would bring trips that are not
theirs: then the cells only show. It takes 15 ms for a day and 38 ms for a month
with the large dataset, where the ten busiest neighborhoods have 68% of the pickups
of an ordinary day.

## Days by what they were like

Recurrent has a row, "Only", that keeps the days of some kinds: Dry, Rain, Snow or
Holiday. With the weekdays and the hours of the rows above it, that is "the
evenings of rainy weekdays of 2012". A day is of one kind: a federal holiday of the
United States, whatever its weather; else of snow, when an inch or more fell; else
of rain, with a millimeter or more of precipitation; else dry. So Dry is an
ordinary dry day, to compare the others with. The header says what a single day in
view was like, "Christmas Day · rain, 2 mm", with its temperatures in the tooltip,
and so does each row of the similar days.

The holidays are worked out from the date (`server/Calendar.hpp`). The weather is
that of Central Park, in `data/weather_central_park.csv`, which `web/run.sh` passes
as `--weather`: the daily summaries of NOAA for station USW00094728 from 2009 to
2013 and for 2024 and 2025, in metric units. It is of the whole day and of one place, so a day of rain may
have had a dry evening. For other years, download it again:

    curl -o data/weather_central_park.csv "https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=USW00094728&startDate=2009-01-01&endDate=2013-12-31&dataTypes=PRCP,SNOW,SNWD,TMAX,TMIN&format=csv&units=metric"

Without it only Holiday can be chosen. `web_calendar_check` checks the holidays
against known dates and the kinds against the file. With the large dataset, 2009 to
2012 have 1,039 dry days, 352 of rain, 30 of snow and 40 holidays; on the weekday
evenings of 2012, from 5 to 8 PM, the 71 of rain have 2% fewer trips an hour than the
181 dry ones and are slower, 11.6 ± 0.2 against 12.1 ± 0.2 miles an hour.

## Why it is as it is

"Why?", in the summary, and the Why tab say what the difference from usual is made
of, as far as the trips themselves can tell: the parts of the selection that
changed more, or less, than the whole. A part is the trips of the selection that
also meet one more condition of the kind a query is made of:

- **When**: some hours of the range, or some of its days when it is long.
- **From where** and **To where**: the neighborhood the trips start or end in.
- **Paid**: by card or in cash.
- **Distance**, **Fare**, **Duration** and **Passengers**: within some limits.

Each row says the part, how far it is from what is usual for it, and its trips
against the usual ones. The mark beside it sets it against the whole: the line is
the whole selection, the dot the part, from all its trips gone to twice as many.
With the city 74% below usual the day Sandy arrived, the evening from 6 PM is 93%
below ("fell more"), as are the trips to the airports and the fares of US$ 45 or
more; Harlem, with as many trips as ever, "fell less". A way of telling the trips
apart with no part to show says so: "Alike: no neighborhood stands apart" is an
answer too.

**A row adds that part to the query**, where it can be looked at and changed like
any other: the hours become the time range, a neighborhood a region, the limits a
filter. So every answer is a query, and its numbers are the ones that query gives.
The list is then asked again of the narrower query, and Back, in it, returns to
the one before, to try another part. Each such query is a step of the history.

Regions are alternatives to each other, and so are the ranges of a filter. So a
neighborhood only narrows a query at the end of the trips its regions leave free:
with regions where the trips start, "To where" adds the neighborhood where they end
and a link to it from each of them. And an attribute already filtered is not
narrowed further. The list says which ways are closed, and why.

The list also says what the day was like ("Rain, 17 mm"), how many of the times
compared with were not days of that kind, and what the same selection shows
against the days like it: "Against 8 days of rain like it: 75% below usual" says
the rain does not account for the drop. "Compare with those" makes that the
comparison: **Days like it**, under Versus, are the same weekday and hours in the
eight nearest weeks, up to half a year away, whose day was of the same kind: dry,
of rain, of snow or a holiday. For an ordinary dry day that is a cleaner baseline
than the weeks around it, which may have a storm or a holiday among them.

How it is decided (`server/Why.hpp`): had the selection changed alike all over,
each part would still be its usual share of it. So the share a part has now is set
against its shares in the comparable times: their median and their robust
deviation, never less than what counting alone gives for a share, plus the counting
error of the share now. A part stands apart when its share is more than 5 such
deviations from the usual one and both it and its difference are of 10 trips in the
data or more. Hours and limits are looked at in every run of slots or bands, and of
the runs that overlap, the one furthest from usual stays; of two that make up the
whole between them, which say the same thing twice, the one that goes the way of
the whole stays. `web_why_check` measures it: made-up selections that change alike
all over, as usual or with a third of their trips, give no part in 400 out of 400;
a neighborhood with 6% of the trips that loses half of them is found 95 times in
100, and four hours that lose a third, 97. With the large dataset, of the 975 days with a normal
number of trips, 76% give no part at all against the weeks around them, and nine in
ten give three or fewer.

What it cannot tell: an event, a strike or a closed bridge are not in the data, so
the answer is where, when and in which trips the difference is, and whether the
weather or a holiday accounts for it, not its cause. A neighborhood is counted by
its whole outline and queried by its largest piece, so the two can differ a little
where it has several. The limits of the bands are fixed: under 1, 2, 3, 5 and 10
miles; under 5, 7.5, 10, 15, 25 and 45 dollars; under 5, 10, 15, 20, 30 and 45
minutes; 1, 2, 3 to 4, and 5 or more passengers.

## Asking in words

Ask, in the bar at the top, takes a question as one would say it: "trips from JFK to
Midtown on rainy Fridays of 2012, from 5 to 8 PM", "was October 29, 2012 unusual?
show me why", "only those paid by card". A language model reads it into a query in
the parts the page has, and the page draws it in the map in hand: the time, the
neighborhoods as regions (with links, for trips from the ones to the others), the
filters, what to compare with, and the list or layer to open. **The answer is
never a number or a sentence about the trips**: it is the query, there to check
and to change like any other, and the numbers are the server's.

Under the question, the box says how it was read:

- **Read as**: the whole query in a sentence.
- How each word that could be read in several ways was read: "evening" as 5 PM to
  8 PM, "the airport" as JFK, "Times Square" as the neighborhood it is in.
- **Not in the query**: what the question asks that a query cannot say (a cause,
  an event), and what of the reading the page could not draw (a neighborhood it
  does not have, a year without trips). The rest is drawn all the same.
- **Back** returns to the query before the question, until the query is changed
  by hand.

The next question is asked of the query as it is then, so "only those of 2 miles or
more" adds to it. The step of the history that a question makes carries it as its
note: `Asked: “…”`.

The page takes nothing on trust. A reading must have the shape of one, name
neighborhoods the server has and times the data covers; whatever does not is left
as it was, and said. With several maps, the question is of the one in hand.

**What goes to the model, and what does not.** The question, the query on screen
(its time, its filters, and its regions by the name of their neighborhood; regions
drawn by hand are only counted), and what the data has: the names of the
neighborhoods, the years, whether payment and weather are known. No trip, no count
and no coordinate leaves this computer. The request is made by a small program,
`web/ask/ask.ts`, which the server runs for each question (`--ask`); the server
itself reaches nothing outside.

**Setting it up.** The program asks Claude through Anthropic's API, with the
official SDK, which finds the credentials by itself:

    ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

and start `web/run.sh` again. Without credentials the box answers how to sign in.
It needs Node 22.18 or later, which runs the program's TypeScript as it is. The
model is `claude-opus-5-6` at `medium` effort, with thinking left to it; the
instructions and the names of the neighborhoods are marked to be cached, as they
do not change between questions. `TAXIVIS_ASK_MODEL` and `TAXIVIS_ASK_EFFORT`
choose others, and `TAXIVIS_ASK_TRACE=1` makes the program say, where the server
was started, how each request ended and the tokens it used, never what was asked.
That model is not offered without the standard 30 days of data retention at
Anthropic. A question it declines for policy reasons is tried on the fallback the
API chooses (`fallbacks: "default"`).

Tried on 2026-12-26 with nine questions on the large dataset: each took one
request and 3 to 9 seconds, with some 4,500 tokens of input, all but a hundred or
so read from the cache, and 250 to 950 of output. They were read into the query
meant, one of them asked in Spanish and answered in it, but for one limit:
"shorter than 20 minutes" came back as 20 or less, and the instructions now say
that limits are inclusive, after which "under 20 minutes" came back as 19. A
question about next year's taxis and the best driver left the query as it was and
said why. The
model keeps what a question does not speak of, filters included, and says so:
after "only card trips of 10 miles or more", a question about another place still
has that filter until it is removed.

`web_ask_check` (CTest, or `npm run check` in `web/ask`) checks the request and
the handling of every answer against a stand-in for the API, and the tests of the
server and of the page use a program that stands in for the model
(`web/tests/fake_ask.py`): no test sends anything out. Nine questions are not a
measure of how well the model reads them: that takes a set of questions with the
queries they should become, and costs what the model charges.

What it does not do: draw a region that is not a neighborhood, answer in words, or
keep a conversation; each question stands alone with the query on screen.

## The history of the analysis

History, in the bar at the top, lists the queries the analysis stopped at. A query
that stays a second on screen becomes a step: those passed through on the way to
another, stepping through the days, do not. A step says what changed to reach it
("Time: Mon, Oct 29, 2012", "Added a pickup region", "Versus the weeks around"),
when, and what it found, in the words of the summary: the trips, how they stand
against what is usual, and what the queries nearby said if they were asked.
Pointing at it gives its whole query.

Clicking a step brings its page back: the query, and the layers, maps and plots as
they were last seen there. What is asked from there is a new step that says where
it comes from ("from 2"), so the history is a tree drawn as a list: the steps on
the way to the one on screen have a dark number. A step is a query, not a moment:
the same query, reached again by any way, is the same step.

Each step takes a note, from its row or from "Add a note" in the summary, which
makes a step of the query on screen at once. The note is shown with the summary
whenever the page is at that step. "With notes" lists only the steps that have
one, to read them in order.

The browser keeps the history of each data set, so reloading the page or closing
the window does not lose it, and other windows of the same data add to the same
one. It keeps 200 steps; beyond that the oldest without a note go. To take it away:

- **Report** downloads the steps listed as a text in Markdown: each with its note,
  its whole query in words, what it found and an address that opens it. The
  numbers are those the page showed.
- **Save** downloads the whole history as a JSON file. Each step has its page, what
  it found with its numbers (`total`, `estimate`, `margin`), and under `queries`
  the query of each map as the server takes it: `ranges`, `constraints` and
  `filters` are the body of `POST /api/trips` and of the other questions, and
  `reference` the times `POST /api/aggregate` compares with.
- **Open** adds the steps of a saved file to the history. A query both have stays
  one step, and takes the note it lacks. A file of other data is refused.
- **Clear**, with a double click, forgets it all.

## Trips by zone: taxis, Uber and Lyft since 2016

Since 2016 the trip records of the TLC no longer say where a trip starts and ends:
they give one of 263 taxi zones for each end. They do cover what the first data did
not: the for-hire companies (Uber, Lyft), and from January 5, 2025 the congestion
fee of lower Manhattan. `src/preprocess/tlc_zones.py` turns the monthly files into
an index the tool opens, with every trip kept at a point of its zone, and the
server is told so with `--zones` (`web/run.sh` does it for a file named
`..._zones...`):

    web/run.sh data/tlc_2024-10_2025-03_zones_sampled_10.kdtrip

With such data the page works by zone, and shows nothing it does not know:

- **No points, no heat map, no animation.** They would draw places within a zone.
  Their switches are off and say why. The Zones layer is on from the start: the
  trips of each zone, or against what is usual there.
- **A region is zones.** Whatever is drawn becomes the zones under it: those whose
  point the shape holds or, when it holds none, the one its middle is in. They take
  the shape's colour, are listed by name, and are selected together. A zone moved
  becomes the zones it is moved over. Double-clicking a zone makes a region of it,
  as with neighborhoods.
- **Service**, under Filters: any, yellow taxis, Uber or Lyft. Why has it as one
  more way of telling the trips apart ("Yellow taxi: fell more"), and a question in
  words can ask for it.
- **Congestion fee** is one more attribute to filter by: `min 0.01` keeps the trips
  that were charged it.
- Everything by neighborhood is by zone: Unusual, Why, Flows, Similar days.

What the records are, and are not. A yellow taxi trip has its fare, tip, tolls,
distance, passengers and how it was paid. A for-hire trip has the fare before
taxes and fees, the tip, tolls and distance; it is paid in the application, so it
counts as paid by card, and the files do not say how many rode. Trips with a zone
the TLC calls unknown, or outside the city, are counted in the whole but are in no
zone. Records that end before they start, last a day or more, or are not of the
month of their file, give or take a day, are left out.

To make the index, with Python and its `duckdb` package to read the files:

    python3 -m venv build/tlc-venv && build/tlc-venv/bin/pip install duckdb
    mkdir -p data/rawData/tlc && cd data/rawData/tlc
    for month in 2024-10 2024-11 2024-12 2025-01 2025-02 2025-03; do
        for kind in yellow fhvhv; do
            curl -C - -O https://d37ci6vzurychx.cloudfront.net/trip-data/${kind}_tripdata_$month.parquet
        done
    done
    cd ../../..
    build/tlc-venv/bin/python src/preprocess/tlc_zones.py trips data/taxi_zone_points.txt data/rawData/tlc/trips.bin \
        --sample 10 data/rawData/tlc/*.parquet
    build/src/preprocess/build_kdtrip data/rawData/tlc/trips.bin data/tlc_2024-10_2025-03_zones_sampled_10.kdtrip

`--sample 10` keeps one trip in ten of each file, in order of pickup, which is what
the estimates and their margins assume; the name of the index says so to
`web/run.sh`. Those six months are 143.7 million trips, of which the index keeps
14.4 million in 1.4 GB: the files are 3.2 GB to download, converting them takes 20
seconds and building the index 2, and the server starts on it in a second. The zones themselves are in the repository: `data/taxi_zones.txt`,
their outlines in the format of the neighborhoods, and `data/taxi_zone_points.txt`,
the point of each. `tlc_zones.py zones` makes both again from the TLC's shapefile
(`https://d37ci6vzurychx.cloudfront.net/misc/taxi_zones.zip`): it turns its feet of
the New York state plane into degrees, keeps the outlines to within 15 feet of
themselves, and checks that the point of every zone is in that zone and no other.

## Regions

Choose Pickup, Dropoff
or Either and draw a rectangle, polygon or freehand shape; the map then shows only
the trips that match any region. A drawing tool stays on, to draw several, until it
is clicked again, another is chosen or Escape is pressed. It draws on the empty
map: dragging a region moves it, and dragging a corner reshapes it, whatever the
tool. With no tool, dragging moves the map. Link
joins an origin to a destination, and those two regions then count only through
the link. A new region is selected. Click a region, or its row in the side bar, to
select it; Shift-click selects several. The cross on a row, or beside
the selected region, deletes it, and so does the Delete key. Escape
cancels. Choosing a type also changes the selected regions.

## Plots

The panel below the map plots the trips on it, with one colour per region group:
an attribute over time, its histogram, or two attributes against each other.
Dragging on the time series queries that time range. In the other two, the wheel
zooms, dragging pans and a double click goes back.

All attributes, beside the time series and beside the histogram, opens a small plot
of every attribute: the series or the histograms. Dragging across any of them
queries that time or filters the trips.

## Filters

Dragging across the histogram keeps only the trips in that range of its
attribute, on the map and in every plot. The Filters panel shows the limits, which
can be typed, and adds filters by fare, tip, distance, duration and passengers;
Payment keeps card or cash trips. Dragging with
Shift adds another range of the same attribute. A trip has to be within some range
of every filtered attribute. An empty limit leaves that side open.

## Animation

The Animation switch under Layers plays the selected trips as taxis moving along
Manhattan's streets: a point with a trail, from blue at the pickup to red at the
dropoff. Meanwhile the fixed points of the Trips layer are faded. The routes are
estimates: the shortest way between both ends, in the time the trip took. Trips
with an end off the street map, like those of the airports, are left out unless
"Outside Manhattan" is checked in the legend: then they go in a straight line. At most 20,000
are animated. The
controls on the map play and pause, choose the moment, the speed and how long a
trail each taxi leaves. It needs `--streets data/manhattan_with_weights.txt`, which
`web/run.sh` passes.

## Several maps

Add map opens another map beside the current one, as a copy of it, up to three.
Each has its own time, regions, filters, layers and time series; the query on the
left and what was found on the right are of the active one, chosen with a click on
a map, and each map says its trips in its title. With Link position, on at first, the
maps move and zoom together. With Link time, the step buttons move the time of all
of them; otherwise, only of the active map. With Link plots, the time series of
every map show the same attribute on the same vertical scale.

## Sharing

Export CSV downloads the selected trips in the desktop application's format. The
address in the browser always leads back to the view on screen: time, regions,
filters, layers, map and plot. Copy link copies it; anyone who can reach the
server opens the same view.

## Heat map and time exploration

The switches under Layers show or hide the trips, the heat map and the
neighborhoods. The heat map counts pickups, dropoffs or both, as chosen in the
region type. Its seven colours stand for the same trips per hour in every map and
time, so its scale goes from "fewer" to "more" and does not stretch to the data.
Neighborhoods are coloured by their pickups or dropoffs, or by the
trips that start and end inside with Either; pointing at one shows its name and
number, and a double click makes a region of it. With "Destinations of the one
pointed at", in the legend, the others are coloured by how many of its pickups they receive.
"Relative to the busiest place" makes the heat map compare places instead of
counting trips per hour: its scale then ends at the trips of the busiest spot, a
square of about 15 m. Base map hides the streets and names. They need `--neighborhoods data/neighborhoods.txt`, which `web/run.sh` passes.

Explore compares the current time range with the next ones, one step apart: a
heat map of each, all with the same scale, and their plots together. Pointing at
a map brings out its curve, the bar under each name compares the totals, and Open
queries that range on the main map. Recurrent
picks years, months, weekdays and hours, such as the Mondays of May; Query joins
those periods and Explore compares them. For Hurricane Sandy, as in the paper's
Figure 12, explore October 28, 2012 with steps of one day.

## Trips by neighborhood and hour

With `--neighborhoods` the server counts, when it starts, the trips of every
neighborhood in every hour of the data: pickups by the hour they start in and
dropoffs by the hour they end in (`server/PlaceHours.hpp`). What looks at many
places and hours at once reads that table instead of the trips: the hours of every
neighborhood for a day take under a millisecond, and asking the index hour by hour
for the four years takes minutes.
With the large dataset it is 132 neighborhoods by 35,088 hours, 36 MB, counted in
0.14 s.

The table holds every trip, whatever the regions and filters of a query, and an
hour has the trips that start in it even when they end later; a query for that
hour only has those that also end in it. The neighborhood of a place comes from a
grid over the outlines, which answers as they do (`server/Neighborhoods.hpp`).
`web_place_hours_check DATA.kdtrip NEIGHBORHOODS.txt [WEEKS]` compares the table
with the trips counted one by one, and the grid with the outlines.

It reads the file in order, not through the index. The index of the large dataset
has a few trips out of place, so a query for a short time can miss one: asked two
weeks at a time, queries find 20 trips fewer than the 21,939,970 of the file, and
the check says so. Queries for a year or more find them all.

## Layout

- `server/`: C++ without Qt. Reads the index with `src/TaxiVis/KdTrip.hpp`.
- `client/`: TypeScript, React, MapLibre and deck.gl. While working on it, run
  `npm run dev` there next to the server for live reload.
- `ask/`: TypeScript run by Node. The program the server runs to have a question in words read
  by a language model, with Anthropic's SDK. `npm run check` there needs no credentials.
- `tests/`: server API, and query, plot and heat map parity with the desktop application (CTest).
  `npm test` in `client/` drives the built client in Google Chrome.

## API

Times are New York wall-clock text, `yyyy-mm-ddThh:mm`. Send requests as
`Content-Type: application/json`: the server limits form data, curl's default, to 8 KB.

- `GET /api/meta`: trip count, initial day, first and last day, years, `sampleRate`
  (1 when the data has every trip) and `cardTips` (whether tips tell card from cash).
  With trips known by zone, `zones` is true and `services` lists those the data has,
  each with its `id` and `name`; the filters then take `service` and `fee` too.
- `POST /api/trips` with `{start, end, zoom?, constraints?}`. A trip must start
  and end in the range. Each constraint is `{pickup?, dropoff?}`, polygons of
  `[latitude, longitude]`; a trip needs to satisfy one of them. `zoom` limits
  the trips returned as the desktop application does. The answer is binary,
  little-endian: uint32 total, uint32 drawn, float64 estimate of the real trips
  and float64 half its 95% interval, then the drawn pickups and the drawn dropoffs
  as float32 longitude, latitude pairs.
- Instead of `start` and `end`, every request accepts `ranges`, a list of
  `{start, end}`.
- Every request accepts `filters`, a list of `{attribute, min?, max?}` with the
  histogram's attributes, `passengers` or `card` (1 for card trips, 0 for the
  others): a trip has to be within some range of each attribute listed. Filtering leaves out trips that end before they start.
- `POST /api/export` with `{ranges, constraints?, filters?}` answers the trips as
  CSV, in order of pickup.
- `GET /api/neighborhoods` answers their outlines as GeoJSON, and `POST` with
  `{ranges, constraints?, filters?, ends}` the trips of each in the data as `counts`, with
  `estimates` and `margins`, in the same order; with `origin`, a position in that order, those picked up there by
  where they are dropped off. With `reference` (see `/api/aggregate`), also `usual` and `references`.
- `GET /api/days` answers what each day of the years of the data was like: its `day`,
  its `kind` (`"dry"`, `"rain"`, `"snow"` or `"holiday"`) when known, the `holiday` it
  is, and `rain` and `snow` in millimeters and `high` and `low` in degrees Celsius
  when the server has the `weather`.
- `POST /api/flows` with `{ranges, constraints?, filters?, limit?}` answers the trips
  from each neighborhood to each other for the `limit` (10) with most of them:
  `places`, the busiest first, and `counts`, `estimates` and `margins` by rows from
  each origin, with one more row and one more in each row for everywhere else.
- `POST /api/hours` with `{start, end, ends}`, a range of whole hours of up to 366
  days and `"pickup"` or `"dropoff"`, answers from the table below: `hours`, the
  trips in the data of each neighborhood in each of them as `counts`, in the order
  of the outlines, and those of everywhere else as `elsewhere`.
- `POST /api/unusual` with `{start, end, ends, reference, limit?}`, a range of whole
  hours of up to 31 days and comparable times as in `/api/aggregate`, answers the
  `stretches` that stand out, the largest differences first and at most `limit` (20)
  of the `found`: for each its `place` and `name`, `ends`, `start` and `end` in seconds
  since the epoch, `trips` and `margin`, `usual`, how far `beyond` it and its `series`
  hour by hour over the range. `clock` says that the clock changes in the range, and
  then nothing is compared.
- `POST /api/why` with `{start, end, constraints?, filters?, reference, by, limit?}`,
  one time range and comparable times as in `/api/aggregate`, answers the `trips` of
  the selection (`value`, `margin`, and those in the `data`), what is `usual` and,
  for each way of telling its trips apart in `by` (`time`, `pickup`, `dropoff`,
  `card`, `distance`, `fare`, `duration`, `passengers`), the `parts` whose share of
  the trips is far from the usual one: at most `limit` (4) of the `found`, those
  that go the way of the whole first and of them the largest `excess`, out of the
  parts `looked` at. A part has its `trips` and `margin`, what is `usual` for it,
  its `share` of the selection and its `usualShare`, the real trips in `excess` of
  that usual share, how many deviations `beyond` it, and what to add to the query to
  have it: `start` and `end` in seconds since the epoch, a `place` with its `name`,
  or a `filter`.
- `POST /api/ask` with `{question, current?}`, when the server was started with
  `--ask PROGRAM`, runs that program with `{question, current, data}` on its input,
  where `data` has the `neighborhoods` by name, the `years`, `firstDay`, `lastDay`,
  `cardTips` and `weather`, and answers what it prints: `{reading, model, usage}`.
  A `reading` has `understood`, `time`, `places`, `filters`, `versus`, `show`,
  `layer`, `assumptions` and `cannot` (`client/src/reading.ts`). What the program
  cannot answer comes back as status 502 with its `error`. `GET /api/meta` says
  whether there is one, in `ask`.
- `POST /api/similar` with `{start, end, ends, limit?}`, a range of whole hours of up
  to 7 days, answers the `days` of the data most like it, at most `limit` (12) of the
  `looked` at: for each its `start` in seconds since the epoch, the share of trips
  `alike`, its `trips` and its `series` of the whole city hour by hour. `ceiling` is
  what two samples of the range itself would have in common, and `trips` and `series`
  are its own.
- `POST /api/routes` with `{ranges, constraints?, filters?, limit?}` answers the
  routes of the animation, with `straight: true` also of the trips off the street map: uint32 trips selected, trips looked at, routes, those of
  them along the streets (first; the others are straight) and points; the points of each route as uint32; every point as float32 longitude,
  latitude; and every time as float32 seconds since the first range starts.
- `POST /api/heatmap` with `{ranges, constraints?, ends, step?}`, where `ends` is
  `"pickup"`, `"dropoff"` or `"either"`. The answer is uint32 trips, uint32 side,
  float64 estimate, float64 half its 95% interval and float64 the trips of the busiest spot, 256 RGBA colours and side × side palette positions, for the area in
  `server/HeatMap.hpp`. `step` 2 or 4 skips pixels, and `relative: true` compares
  each place with the busiest.
- `POST /api/aggregate` with `{start, end, constraints?, plot, ...}` answers JSON
  with one entry in `groups` for each `group` number of the constraints, or
  group -1 without constraints. Dollars, miles and minutes.
  - `plot: "series"`, `attribute`, `bins`: `values` of each slot of `width` seconds
    from `start`, both in seconds since the epoch.
  - `plot: "histogram"`, `attribute`, `bins`: trips in equal bins from `low` to `high`.
  - `plot: "scatter"`, `x`, `y`: at most about 20,000 points, `drawn` of `total`.

  With `compare: true` there is one group for each range, from 1, and all their
  series begin at the start of the first range.

  Series and histograms give `values` as estimates of the real trips and `margins`,
  half their 95% intervals (null when the trips are too few). `tips: "all"` takes
  tips over every trip instead of card trips only.

  A series with `reference`, up to 32 lists of ranges that each stand for one
  comparable time, also gives each group `usual`: the `median`, `low` and `high` of
  each slot over those times, or nulls when too few have trips. `references` says
  how many were `asked`, how many were `used` and how many are `needed`. It does not
  go with `compare`.

  The attributes are listed in `server/Aggregate.hpp`.
- Errors are `{"error": "..."}` with status 400.
