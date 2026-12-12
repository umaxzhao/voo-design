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


def run(binary, directory, count, repeat, unique=False, diagnose=False):
    trace = directory / f"{count}-{repeat}.json"
    trace.unlink(missing_ok=True)
    load = os.getloadavg()[0]
    result = subprocess.run(
        ["/usr/bin/time", "-l", binary, "--bench-window", f"nodes:{count}", trace, "200", "--input",
         *(["--unique"] if unique else [])],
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
        details = []
        if diagnose:
            tail = sorted(costs, key=lambda c: c["paint_us"])[37]
            details = ["unique" if unique else "wrapped",
                       *(percentile([c[k] for c in costs], p) / 1000
                         for k in ("text_ns", "ellipse_ns") for p in (.5, .95)),
                       *(sum(c[k] for c in costs) for k in ("ellipses", "hits", "clears")),
                       sum(c["clear_ns"] for c in costs) / 1000,
                       max(c["clear_ns"] for c in costs) / 1000,
                       tail["text_ns"] / 1000, tail["ellipse_ns"] / 1000,
                       tail["clear_ns"] / 1000, tail["cull_us"]]
        yield [directory.name, count, repeat, phase, *report["stage"], report["scale"], load,
               report["firstFrameMs"], frames[0][1]["paint_us"], rss / 2**20,
               percentile(gaps, .5), percentile(gaps, .95), sum(ms > 1000 / 60 for ms in gaps),
               sum(ms > 1000 / 30 for ms in gaps),
               *(percentile([c[k] for c in costs], p) for k in ("input_us", "paint_us", "cull_us") for p in (.5, .95)),
               sum(c["culled"] for c in costs), paint["nodes"],
               *(paint[k + "MsPerFrame"] for k in ("text", "ellipse", "path", "loop")), *details]


if __name__ == "__main__":
    focused = sys.argv[1:2] == ["--pan-check"]
    diagnose = focused or sys.argv[1:2] == ["--diagnose"]
    binaries = sys.argv[2:] if diagnose else sys.argv[1:]
    labels = ("control", "v1", "v2") if diagnose else ("before-run", "after-run")
    builds = list(zip(binaries, labels, strict=True))
    columns = "build nodes run phase w h dpr load1 first_ms first_paint_us peak_mib gap50_ms gap95_ms gt16_67 gt33_33 input50_us input95_us paint50_us paint95_us cull50_us cull95_us skipped painted_total text_ms ellipse_ms path_ms loop_ms"
    if diagnose:
        columns += " layout text50_us text95_us ellipse50_us ellipse95_us ellipses hits clears clear_total_us clear_max_us tail_text_us tail_ellipse_us tail_clear_us tail_cull_us"
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(columns.split())
    for repeat in range(1, 7 if focused else 4):
        cases = [(400, False), (1000, False), (5000, False)]
        if focused:
            cases = [(1000, False)]
        elif diagnose:
            cases.append((5000, True))
        for count, unique in cases:
            root = Path("target")
            if focused:
                root /= "pan-check"
            elif diagnose:
                root /= "unique" if unique else "wrapped"
            reference = None
            for binary, label in builds:
                directory = root / label
                directory.mkdir(parents=True, exist_ok=True)
                for row in run(binary, directory, count, repeat, unique, diagnose):
                    writer.writerow(round(v, 3) if isinstance(v, float) else v for v in row)
                trace = json.loads((directory / f"{count}-{repeat}.json").read_text())
                signature = (trace["stage"], trace["scale"], trace["paint"]["nodes"],
                             [c["culled"] for c in trace["costs"]])
                assert reference is None or signature == reference
                reference = signature
                sys.stdout.flush()
            # Rotate the first process across repeats for every diagnostic case.
            builds = builds[1:] + builds[:1]
