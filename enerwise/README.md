# ENERWISE – Smart Campus Electricity Consumption Monitoring System

## Run
Open `index.html` in a modern browser. Internet is needed once to load Chart.js.

## Features
Dashboard, add reading (consumption = current − previous), building details, daily/weekly/monthly/building charts, searchable history with delete, energy insights.

## Notes
- Sample readings are **demonstration data** (marked "Demo"). No physical meters are connected.
- Data is stored in this browser's LocalStorage.
- "Relatively high" means over the threshold set in Settings (default 15%) above the building average for the last 30 days.
- Added rules: one reading per building per date; no future dates.
- To extend: edit `SAMPLE` in `js/script.js` for buildings; add a section in HTML, a nav link, and a branch in `render()`.
- `images/` is reserved for logos or screenshots.
