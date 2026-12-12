# Native GPUI ancestor clip cache under a moving preview (2026-12-12)

This compares #186's ancestor clip cache with and without the cache while
#191's move preview changes the document revision on every drag frame. It only
exercises the macOS native GPUI component. It does not run the web suite, the PC
host, or the Windows or Linux clients.

## Setup

- Apple M4 Pro (12 cores), macOS 26.5.2 (25F84), Cargo and Rust 1.100.0.
- Joint tree `898b3c75a062c520ccaf152732be1aea92410938` from baseline
  `75c3d4a50`, #182, #186 `9f855761f`, #188, #189, #190 and #191 `5ecf0028f`.
- One release build, one process at a time, `-j 1`.
- Load average at launch was 7.60 to 21.57 across the runs. It was clearly
  unstable, so only the on/off pair inside the same round is compared, never
  absolute values across rounds.
- The instrumented binary used for the timed runs had SHA-256
  `052afed22a43655b0f94b2f4fa71d187cd1a2bc290ede0152e12ec83f342b3c7`.

`ClipCache` keys entries by parent node. Its generation hashes the document
revision, stage origin, pan and zoom. `History::document_mut` calls
`Document::touch`, so every frame of #191's `move_drag::update` gets a new
revision and drops the whole map. During a drag only siblings painted in the
same frame can reuse a chain; across frames nothing survives. When the view is
still, the generation stays constant and entries survive across frames.

## Method

The joint tree was extracted to an isolated temporary directory and only the
instrumentation in [native-gpui-clip-cache.patch](native-gpui-clip-cache.patch)
was applied. Production sources were not changed. The instrumentation:

- counts clip hits, rebuilds (misses), generation clears, build nanoseconds and
  mismatches per frame and writes them to the existing benchmark JSON;
- can switch the cache off (`VOO_BENCH_CLIP_CACHE=off`). Off skips the
  generation and key hashes and walks the ancestor chain for every painted
  node, which is the pre-#186 work path;
- can re-walk the chain without the cache for every painted node and compare it
  with the cached value (`VOO_BENCH_CLIP_CHECK=1`). This doubles ancestor work,
  so those runs are validation only and never enter the timing table.

The replay uses the real GPUI window, the real `paint_canvas` loop and #191's
real `move_drag`, undo and redo handlers. Each 100-frame block is: 10 settle
frames, press and 39 move frames on the root clipping Frame, release, undo,
redo, Alt copy drag for 39 frames, release, undo, redo, then undo again. The
5000-node distinct-parent case ran 100 frames; every other case ran 200.

Content nodes per scenario (`count`), plus their frames:

| Scenario | Shape |
| --- | --- |
| `siblings-d1` | one clipping parent, `count` children, depth 1 |
| `siblings-d5` | one clipping parent, `count` children, 5 nested clipping frames |
| `distinct-d1` | `count` parents with one child each, depth 1 |
| `distinct-d3` | `count` parents with one child each, 3 nested frames |
| `mixed-d3` | 100 parents of 50 children, depth 3 |
| `unique-d1` | `count` independent root frames with one child each: no parent is ever shared |

All children have distinct positions. Three serial on/off pairs were run per
scenario with the order rotated each round. `p50`/`p95` below are the median of
the three per-round phase percentiles; raw per-run rows are in
[native-gpui-clip-cache.csv](native-gpui-clip-cache.csv).

## Measurements

Paint p50/p95 in microseconds, cache on / cache off. Both modes have the same
frame count per phase.

| Scenario | Nodes | Drag: move root Frame | Drag: Alt copy |
| --- | --- | --- | --- |
| `siblings-d1` | 1000 | 527/690 vs 597/752 | 1824/1876 vs 2520/3867 |
| `siblings-d5` | 5000 | 7891/9993 vs 9044/12111 | 104492/128513 vs 186320/304493 |
| `mixed-d3` | 5000 | 24650/25024 vs 46304/55930 | 111655/122962 vs 241025/361232 |
| `distinct-d1` | 1000 | 4244/4677 vs 4332/4834 | 19699/20973 vs 21750/22943 |
| `distinct-d1` | 5000 | 65801/81485 vs 61986/65459 | 398788/485440 vs 431117/479832 |
| `distinct-d3` | 1000 | 35979/48673 vs 35216/42251 | 172266/211041 vs 171042/219939 |
| `unique-d1` | 1000 | 4390/5308 vs 4293/5171 | 4383/6661 vs 4267/4710 |

Per-frame hits and rebuilds during a drag (medians; clears are exactly 1 per
frame in every scenario, so `hits` are in-frame sibling reuse only):

| Scenario | Hits/frame | Rebuilds/frame on | Rebuilds/frame off |
| --- | --- | --- | --- |
| `siblings-d1` | 999 | 2 | 1001 |
| `siblings-d5` | 4999 | 6 | 5005 |
| `mixed-d3` | 4999 | 301 | 5300 |
| `distinct-d1` 1000 | 999 | 1001 | 2000 |
| `distinct-d1` 5000 | 4999 | 5001 | 10000 |
| `distinct-d3` 1000 | 999 | 3001 | 4000 |
| `unique-d1` | 0 | 1000 | 1000 |

Across-frame reuse does exist, but only when the view is still: during a
25-frame settle block the generation cleared once and entries served about
1000 to 10000 hits per frame (all painted nodes with a parent). During a drag
the clear count is one per frame, so no entry survives to the next frame.

Process CPU seconds (user + sys) per run, on / off:

| Scenario | Round 1 | Round 2 | Round 3 |
| --- | --- | --- | --- |
| `siblings-d1` | 1.11/1.12 | 1.08/1.22 | 1.02/1.13 |
| `siblings-d5` | 10.69/25.86 | 18.02/24.99 | 18.32/25.11 |
| `mixed-d3` | 21.64/35.54 | 22.71/34.32 | 21.99/33.68 |
| `distinct-d1` 1000 | 3.57/3.98 | 3.64/3.85 | 3.88/3.81 |
| `distinct-d1` 5000 | 28.51/29.83 | 28.63/30.85 | 28.04/30.07 |
| `distinct-d3` 1000 | 24.66/25.23 | 25.57/26.87 | 25.99/25.88 |
| `unique-d1` | 1.66/1.85 | 1.64/1.56 | 1.57/1.51 |

## Findings

- **No consistent regression.** Where parents are shared the cache wins in
  every round, by 10 to 60 percent of paint p50. In the distinct and unique
  cases the per-round p50 differences change sign: `distinct-d1` 5000 was
  +10, +5 and -2 percent for move and -6, -13, -8 percent for Alt; `unique-d1`
  was -12, +8, -1 percent and -3, +3, +8 percent. CPU totals are mixed in the
  same way. The load variation is larger than these differences.
- **The dominant cost is not the cache.** Rebuilding a chain scans
  `document.nodes` linearly for every ancestor. `unique-d1` is the worst case
  for reuse and still spends about 1.2 ms per frame in chain builds at only
  2000 nodes. `distinct-d1` at 5000 parents spends about 25 ms per frame in
  builds and paints around 66 ms at p50 with either mode. That cost exists
  before and after #186.
- **`#191` does invalidate every drag frame**, but the measured loss is the
  loss of cross-frame reuse, which only matters when the view is still.
  In-frame sibling reuse remains and is what the cache delivers during a drag.
- Because there is no quantified regression, no production change was made.
  Global generation validation was not relaxed.

## Clip bounds check

In check mode every painted node's cached clip is compared with a fresh
ancestor walk. Frames with a mismatch:

| Scenario | Frames | Mismatches |
| --- | --- | --- |
| `distinct-d1` 1000 | 200 | 0 |
| `siblings-d5` 5000 | 199 | 0 |
| `mixed-d3` 5000 | 199 | 0 |
| `distinct-d3` 1000 | 99 | 0 |

This covers nested clipping, a moving parent Frame, Alt copy, undo and redo.
No stale clip was observed.

## Outlier frames

- `siblings-d1`: no frame above 16.67 ms paint in either mode.
- Heavy documents are CPU bound: `distinct-d1` 5000 had 39/39 drag frames
  above 16.67 ms in both modes, `mixed-d3` and `distinct-d3` had 78/78. This is
  the ancestor-scan cost, not a cache regression.
- The largest frame in the Alt phase was 501869 us on and 509326 us off in
  different rounds; the spread between rounds exceeds the on/off difference.
- `unique-d1` had 2 frames above 16.67 ms (maximum 20.0 ms) in one on run and
  none in the other five runs.

## Limits

Synthetic documents, one Mac, high and varying background load, and no GPU
present timing. Paint microseconds are CPU work in the GPUI paint callback, not
displayed frame rate. The measurements cannot establish performance on customer
documents.

## Reproduce

```sh
scratch=$(mktemp -d /tmp/voo-186-clip.XXXXXX)
repo=/Users/umax/orca/workspaces/voo_design/voo-astra-gpui
cd "$repo"
objects=$(git rev-parse --path-format=absolute --git-path objects)
GIT_DIR=/tmp/voo-186-enY1DY/combined/objects.git \
GIT_ALTERNATE_OBJECT_DIRECTORIES="$objects" \
  git archive 898b3c75a062c520ccaf152732be1aea92410938 \
    native/gpui-editor docs/examples tests/fixtures | tar -x -C "$scratch"
cd "$scratch"
patch -p1 < "$repo/docs/performance/native-gpui-clip-cache.patch"
export CARGO_TARGET_DIR="$repo/native/gpui-editor/target"
cargo build --locked --release -j 1 --manifest-path native/gpui-editor/Cargo.toml
bin=$CARGO_TARGET_DIR/release/voo-gpui-editor
for round in 1 2 3; do
  VOO_BENCH_SCENARIO=siblings-d5 "$bin" \
    --bench-window nodes:5000 "trace-$round-on.json" 200 --input
  VOO_BENCH_SCENARIO=siblings-d5 VOO_BENCH_CLIP_CACHE=off "$bin" \
    --bench-window nodes:5000 "trace-$round-off.json" 200 --input
done
```

The committed CSV was produced by the same loop over the seven scenarios with
the order rotated every round, parsing `/usr/bin/time -l` for CPU and RSS and
the JSON `costs` array for per-frame paint, hit, rebuild, clear and build times.
The validation runs set `VOO_BENCH_CLIP_CHECK=1` and read `clipCache.mismatches`.
