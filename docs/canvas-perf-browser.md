# Canvas browser benchmark

> Generated 2026-12-11T19:13:30.978Z by `node scripts/canvas-perf/bench.mjs`.
> Headless Chromium 156.0.8078.4, viewport 1440x1000, sample 1500 ms per scenario, Apple M4 Pro.

Frame intervals come from `requestAnimationFrame` while the scenario drives the live engine every frame; `action` is the synchronous JS time of one scenario step. Heap and CPU are read from the browser after each case. Software rendering in headless Chromium, development build: use these numbers for trends on one machine, not as absolute product FPS.

| Layers | Scenario | FPS | p50 frame (ms) | p95 frame (ms) | Worst frame (ms) | p50 action (ms) | p95 action (ms) | Heap (MB) | CPU (ms) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 400 | pan | 46.00 | 16.70 | 33.40 | 33.40 | 1.300 | 1.700 | 71.3 | 462 |
| 400 | zoom | 59.34 | 16.70 | 16.80 | 33.30 | 1.300 | 1.400 | 95.4 | 1229 |
| 400 | marquee | 50.77 | 16.70 | 33.40 | 33.40 | 0.000 | 0.100 | 102.3 | 67 |
| 400 | drag | 59.34 | 16.70 | 16.80 | 33.30 | 0.000 | 0.100 | 82.8 | 651 |
| 400 | layers | 54.67 | 16.70 | 33.30 | 33.40 | 1.000 | 1.200 | 96.2 | 528 |
| 400 | undo | 59.33 | 16.70 | 16.80 | 33.30 | 0.100 | 0.200 | 83.9 | 78 |
| 400 | select | 58.03 | 16.70 | 16.80 | 66.70 | 0.000 | 0.100 | 87.7 | 71 |
| 1000 | pan | 46.00 | 16.70 | 33.40 | 50.00 | 2.400 | 2.700 | 86.1 | 554 |
| 1000 | zoom | 59.33 | 16.70 | 16.80 | 33.30 | 2.500 | 2.700 | 97.4 | 1384 |
| 1000 | marquee | 50.77 | 16.70 | 33.40 | 33.40 | 0.000 | 0.100 | 82.8 | 62 |
| 1000 | drag | 60.00 | 16.70 | 16.80 | 16.80 | 0.100 | 0.100 | 93.8 | 695 |
| 1000 | layers | 54.79 | 16.70 | 33.30 | 33.40 | 1.300 | 1.700 | 97.3 | 589 |
| 1000 | undo | 58.00 | 16.70 | 16.80 | 49.90 | 0.100 | 0.200 | 91.6 | 93 |
| 1000 | select | 58.02 | 16.70 | 16.80 | 50.00 | 0.000 | 0.100 | 95.6 | 63 |
| 5000 | pan | 44.18 | 16.70 | 33.40 | 50.10 | 10.600 | 11.100 | 94.1 | 1336 |
| 5000 | zoom | 30.33 | 33.30 | 33.40 | 33.40 | 10.700 | 11.000 | 119.0 | 1536 |
| 5000 | marquee | 48.79 | 16.70 | 33.40 | 33.40 | 0.000 | 0.100 | 129.0 | 91 |
| 5000 | drag | 37.59 | 33.20 | 50.00 | 66.70 | 0.200 | 0.300 | 242.3 | 1479 |
| 5000 | layers | 51.43 | 16.70 | 33.40 | 50.00 | 3.000 | 3.300 | 275.7 | 836 |
| 5000 | undo | 58.67 | 16.70 | 16.70 | 33.40 | 0.100 | 0.200 | 259.2 | 101 |
| 5000 | select | 58.67 | 16.70 | 16.70 | 50.00 | 0.000 | 0.100 | 262.8 | 45 |
