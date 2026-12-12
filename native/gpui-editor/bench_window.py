"""Run serial macOS GPUI replays. Keep JSON traces and print one CSV row per phase."""
import csv
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def percentile(values, p):
    return sorted(values)[round((len(values) - 1) * p)]


def run(binary, directory, count, repeat):
    trace = directory / f"{count}-{repeat}.json"
    trace.unlink(missing_ok=True)
    load = os.getloadavg()[0]
    result = subprocess.run(
        ["/usr/bin/time", "-l", binary, "--bench-window", f"nodes:{count}", trace, "200", "--input"],
        stderr=subprocess.PIPE, text=True, timeout=120,
    )
    trace.with_suffix(".log").write_text(result.stderr)
    result.check_returncode()
    rss = int(re.search(r"(\d+)\s+maximum resident set size", result.stderr)[1])
    report = json.loads(trace.read_text())
    # intervals[0] covers startup. Each later interval closes the previous render.
    frames = list(zip(report["intervals"][1:], report["costs"], strict=True))
    assert report["nodes"] == count and len(frames) == 199
    assert all(cost["paint_us"] for _, cost in frames)
    paint = report["paint"]
    assert paint["nodes"] and not report["rasterRenders"]
    for phase in ("pan", "zoom", "drag"):
        samples = [(ms, c) for (label, ms), c in frames if label == phase]
        gaps, costs = zip(*samples)
        assert len(costs) == 40
        if phase == "drag":
            assert all(c["dragging"] for c in costs)
            assert len({c["revision"] for c in costs}) == len(costs)
        yield [directory.name, count, repeat, phase, *report["stage"], report["scale"], load,
               report["firstFrameMs"], frames[0][1]["paint_us"], rss / 2**20,
               percentile(gaps, .5), percentile(gaps, .95), sum(ms > 1000 / 60 for ms in gaps),
               sum(ms > 1000 / 30 for ms in gaps),
               *(percentile([c[k] for c in costs], p) for k in ("input_us", "paint_us", "cull_us") for p in (.5, .95)),
               sum(c["culled"] for c in costs), paint["nodes"],
               *(paint[k + "MsPerFrame"] for k in ("text", "ellipse", "path", "loop"))]


if __name__ == "__main__":
    builds = [(binary, Path("target") / label) for label, binary in zip(("before-run", "after-run"), sys.argv[1:], strict=True)]
    for _, directory in builds:
        directory.mkdir(parents=True, exist_ok=True)
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow("build nodes run phase w h dpr load1 first_ms first_paint_us peak_mib gap50_ms gap95_ms gt16_67 gt33_33 input50_us input95_us paint50_us paint95_us cull50_us cull95_us skipped painted_total text_ms ellipse_ms path_ms loop_ms".split())
    for repeat in range(1, 4):
        for count in (400, 1000, 5000):
            # Alternate order within each pair to spread out competing load.
            for binary, directory in builds:
                for row in run(binary, directory, count, repeat):
                    writer.writerow(round(v, 3) if isinstance(v, float) else v for v in row)
                sys.stdout.flush()
            builds.reverse()