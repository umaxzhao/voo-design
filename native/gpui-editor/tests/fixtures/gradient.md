# Native linear gradient check

Use the bundled GPUI editor and a fresh, writable test directory. Record the build revision, OS, and actual editor process. A WebView fallback exercises a different implementation. The following is a procedure for the PC acceptance operator. It does not record a Windows or Linux result.

1. Choose **Open** in the GPUI toolbar and select `native/gpui-editor/tests/fixtures/gradient.svg`. The white 120 × 60 page contains a 100 × 40 rectangle at (10, 10). Its horizontal gradient runs from x = 30 to x = 90. Check the canvas separately from the exported files.
2. Cancel **Save**, then choose **Save** again and write `gradient.voo` in the test directory. Close and relaunch the editor. Choose **Open** on that saved file, then **Export SVG** and **Export PNG** into the same test directory.
3. Parse the SVG and check the referenced linear gradient for four stops at 10%, 40%, 60% and 90%. The middle pair are green at 128/255 opacity. Decode the PNG, confirm 240 × 120 for the toolbar's 2× export and sample the pixels below. Allow one byte of rounding per channel. A red-to-blue interpolation without the two green stops fails.

| 1× document pixel | 2× PNG pixel | RGBA on white |
| --- | --- | --- |
| (35, 30) | (70, 60) | 255, 0, 0, 255 |
| (60, 30) | (120, 60) | 127, 255, 127, 255 |
| (84, 30) | (168, 60) | 0, 0, 255, 255 |

For the non-windowed Rust checks, run this from the repository root. The `gradient_tests` cases also construct a `.voo` directly with an explicit line overriding a conflicting 135° angle. This separates paint parsing and file persistence from SVG ingestion.

```sh
cargo test --manifest-path native/gpui-editor/Cargo.toml --locked -j1 --bin voo-gpui-editor gradient -- --test-threads=1
```
