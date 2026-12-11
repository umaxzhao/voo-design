# UI audit screenshot baselines

`tests/e2e/ui-audit.e2e.mjs` drives the editor through fixed states (widths
390 / 768 / 1440, dark and light, en and zh; screenshots are English-only) and
compares each rendered frame with a PNG stored here. It also scans every state
for layout invariants (covered controls, clipped text, undersized touch
targets).

## One set per platform

Each platform keeps its own directory:

```
ui-baselines/
  darwin/   # macOS (committed)
  linux/    # Linux CI
  win32/    # Windows
```

Text rasterisation and font fallback differ between operating systems, so a
baseline captured on macOS is not a valid expectation for Linux. The gate
chooses `ui-baselines/<process.platform>/` automatically. Comparison tolerance
(0.05% of pixels, antialias-aware) is there for run-to-run noise on one
platform, not for cross-platform differences.

A missing platform directory, or a missing file inside it, is a hard failure.
The gate never creates baselines silently: the error names the platform, the
expected path and the command to capture it.

## Commands

```sh
# Audit against this platform's committed set.
node tests/e2e/ui-audit.e2e.mjs

# Capture or refresh this platform's set, then review the images and commit.
UPDATE_UI_BASELINES=1 node tests/e2e/ui-audit.e2e.mjs

# Optional output directory for .actual.png / .diff.png on failures.
VOO_UI_AUDIT_OUT=/tmp/voo-ui-audit node tests/e2e/ui-audit.e2e.mjs
```

To add a platform, run the update command on that operating system, review the
screenshots (the audit prints the states it wrote), and commit the new
directory. Do not copy another platform's files into it.

## Reading a failure

- `VISUAL <state>: <n>% pixels changed` - the actual and diff images are in the
  output directory. Check whether the change is intentional; if it is, refresh
  the baseline and review the diff in the commit.
- `MISSING <state>` - no baseline for this platform (or this new state). Run
  the update command on this platform.
- `LAYOUT <kind>: <target>` - a layout invariant broke; fix the UI or, only
  after review, add a documented entry to `ui-audit-accepted.mjs`.
