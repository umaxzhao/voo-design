# Canvas browser benchmark

> Generated 2026-12-11T19:29:55.525Z by `node scripts/canvas-perf/bench.mjs`.
> Headless Chromium 156.0.8078.4, viewport 1440x1000, sample 1500 ms per scenario, Apple M4 Pro.

Frame intervals come from `requestAnimationFrame` while the scenario drives the live engine every frame; `action` is the synchronous JS time of one scenario step. Heap and CPU are read from the browser after each case. Software rendering in headless Chromium, development build: use these numbers for trends on one machine, not as absolute product FPS.

| Layers | Scenario | FPS | p50 frame (ms) | p95 frame (ms) | Worst frame (ms) | p50 action (ms) | p95 action (ms) | Heap (MB) | CPU (ms) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 400 | pan | 35.61 | 33.30 | 50.00 | 50.00 | 1.600 | 2.300 | 82.0 | 926 |
| 400 | zoom | 59.33 | 16.70 | 16.80 | 33.30 | 1.300 | 1.500 | 100.5 | 1280 |
| 400 | marquee | 50.11 | 16.70 | 33.40 | 33.40 | 0.000 | 0.000 | 81.8 | 66 |
| 400 | drag | 60.00 | 16.70 | 16.70 | 16.80 | 0.100 | 0.200 | 94.2 | 623 |
| 400 | layers | 54.00 | 16.70 | 33.30 | 33.40 | 1.000 | 1.200 | 101.6 | 535 |
| 400 | undo | 58.69 | 16.70 | 16.80 | 50.00 | 0.100 | 0.200 | 119.3 | 97 |
| 400 | select | 58.00 | 16.70 | 16.80 | 50.00 | 0.000 | 0.100 | 97.9 | 55 |
| 1000 | pan | 43.52 | 16.70 | 33.40 | 49.90 | 2.600 | 2.800 | 115.6 | 776 |
| 1000 | zoom | 51.33 | 16.70 | 33.30 | 33.40 | 2.600 | 3.400 | 78.2 | 1472 |
| 1000 | marquee | 48.67 | 16.70 | 33.40 | 50.10 | 0.000 | 0.000 | 90.4 | 77 |
| 1000 | drag | 60.00 | 16.70 | 16.80 | 16.80 | 0.100 | 0.100 | 85.4 | 747 |
| 1000 | layers | 54.00 | 16.70 | 33.30 | 33.40 | 1.400 | 1.900 | 89.7 | 599 |
| 1000 | undo | 58.00 | 16.70 | 16.80 | 33.40 | 0.100 | 0.200 | 83.8 | 91 |
| 1000 | select | 58.00 | 16.70 | 16.80 | 50.00 | 0.000 | 0.100 | 87.5 | 59 |
| 5000 | pan | 36.00 | 16.70 | 50.10 | 66.70 | 11.200 | 13.000 | 115.9 | 1337 |
| 5000 | zoom | 29.67 | 33.30 | 33.40 | 50.00 | 11.100 | 11.600 | 134.8 | 1552 |
| 5000 | marquee | 50.00 | 16.70 | 33.40 | 50.00 | 0.000 | 0.100 | 144.5 | 97 |
| 5000 | drag | 42.86 | 16.70 | 33.40 | 50.00 | 0.200 | 0.300 | 116.7 | 1364 |
| 5000 | layers | 54.00 | 16.70 | 33.30 | 49.90 | 2.900 | 3.100 | 151.7 | 800 |
| 5000 | undo | 58.68 | 16.70 | 16.80 | 33.40 | 0.100 | 0.200 | 156.6 | 101 |
| 5000 | select | 58.67 | 16.70 | 16.80 | 50.00 | 0.000 | 0.100 | 160.3 | 67 |
