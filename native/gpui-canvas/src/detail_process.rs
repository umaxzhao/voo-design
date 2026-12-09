//! Serial local browser rendering. Reading, decoding and disposal stay off the UI thread.
use crate::detail_view::Viewport;
use base64::{Engine, engine::general_purpose::STANDARD};
use gpui::RenderImage;
use image::{Frame, GenericImageView, ImageDecoder, codecs::png::PngDecoder};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    env,
    ffi::OsString,
    io::{BufRead, BufReader, Cursor, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, mpsc},
    thread,
    time::Duration,
};

#[derive(Clone)]
pub(super) struct Config {
    node: OsString,
    script: PathBuf,
    source: PathBuf,
    hash: String,
}

impl Config {
    pub fn new(manifest: &Path, hash: Option<&str>) -> Option<Self> {
        // Existing version-one exports already record the source content hash.
        // Manifests never select an executable or script.
        let hash = hash.filter(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()))?;
        let source = env::var_os("VOO_GPUI_DETAIL_SOURCE")
            .map(PathBuf::from)
            .unwrap_or_else(|| manifest.with_file_name("source.fig"))
            .canonicalize()
            .ok()?;
        let script = env::var_os("VOO_GPUI_DETAIL_SCRIPT")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/gpui-canvas-detail.mjs")
            });
        Some(Self {
            node: env::var_os("VOO_GPUI_NODE").unwrap_or_else(|| "node".into()),
            script,
            source,
            hash: hash.to_ascii_lowercase(),
        })
    }
}

pub(super) struct Patch {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub image: Arc<RenderImage>,
}

pub(super) struct DetailFrame {
    pub patches: Vec<Patch>,
    pub rgba_sha256: Option<String>,
}

impl DetailFrame {
    fn decode(png: &[u8], view: Viewport, trace: bool) -> Result<Self, String> {
        let decoder = PngDecoder::new(Cursor::new(png)).map_err(|e| e.to_string())?;
        if decoder.dimensions() != (view.width, view.height) {
            return Err("detail PNG dimensions differ from requested viewport".into());
        }
        let mut rgba = image::DynamicImage::from_decoder(decoder)
            .map_err(|e| e.to_string())?
            .into_rgba8();
        let rgba_sha256 = trace.then(|| format!("{:x}", Sha256::digest(rgba.as_raw())));
        for pixel in rgba.pixels_mut() {
            pixel.0.swap(0, 2);
        }
        let mut patches = Vec::new();
        // Every patch fits the default Metal atlas. Avoid another full-viewport
        // texture allocation on top of the decoded buffer, especially on Retina.
        for y in (0..view.height).step_by(1024) {
            for x in (0..view.width).step_by(1024) {
                let width = 1024.min(view.width - x);
                let height = 1024.min(view.height - y);
                let image = rgba.view(x, y, width, height).to_image();
                patches.push(Patch {
                    x,
                    y,
                    width,
                    height,
                    image: Arc::new(RenderImage::new([Frame::new(image)])),
                });
            }
        }
        Ok(Self {
            patches,
            rgba_sha256,
        })
    }
}

#[derive(Deserialize)]
struct Reply<'a> {
    id: u64,
    #[serde(borrow)]
    png: Option<&'a str>,
    error: Option<String>,
}

pub(super) struct Session {
    child: Option<Child>,
    input: Option<ChildStdin>,
    output: mpsc::Receiver<Result<Vec<u8>, String>>,
    id: u64,
}

impl Session {
    pub fn open(config: &Config) -> Result<Self, String> {
        let mut child = Command::new(&config.node)
            .arg(&config.script)
            .arg(&config.source)
            .env("VOO_GPUI_EXPECT_SHA256", &config.hash)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|e| format!("start local detail renderer: {e}"))?;
        let input = child.stdin.take();
        let mut reader = BufReader::new(child.stdout.take().expect("piped child output"));
        let (send, output) = mpsc::sync_channel(1);
        thread::spawn(move || {
            // 16 MP RGBA, PNG filter bytes and base64 overhead.
            const MAX_LINE: u64 = 92 * 1024 * 1024;
            loop {
                let mut line = Vec::new();
                let read = (&mut reader).take(MAX_LINE).read_until(b'\n', &mut line);
                let message = match read {
                    Ok(0) => break,
                    Ok(_) if line.last() == Some(&b'\n') => Ok(line),
                    Ok(_) => Err("oversized or incomplete detail reply".to_owned()),
                    Err(e) => Err(format!("read detail reply: {e}")),
                };
                let failed = message.is_err();
                if send.send(message).is_err() || failed {
                    break;
                }
            }
        });
        Ok(Self {
            child: Some(child),
            input,
            output,
            id: 0,
        })
    }

    pub fn render(&mut self, view: Viewport, trace: bool) -> Result<DetailFrame, String> {
        self.id += 1;
        let input = self.input.as_mut().expect("active session");
        let mut command = serde_json::to_value(view).map_err(|e| e.to_string())?;
        command["id"] = self.id.into();
        writeln!(input, "{command}")
            .and_then(|_| input.flush())
            .map_err(|e| e.to_string())?;
        let line = self
            .output
            .recv_timeout(Duration::from_secs(75))
            .map_err(|e| e.to_string())??;
        let response: Reply = serde_json::from_slice(&line).map_err(|e| e.to_string())?;
        if response.id != self.id {
            return Err("detail renderer returned the wrong view id".into());
        }
        let encoded = response.png.ok_or_else(|| {
            response
                .error
                .unwrap_or_else(|| "missing detail PNG".into())
        })?;
        let png = STANDARD.decode(encoded).map_err(|e| e.to_string())?;
        DetailFrame::decode(&png, view, trace)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        // EOF lets Node close its WebKit host and remove the temporary store.
        self.input.take();
        if let Some(mut child) = self.child.take() {
            thread::spawn(move || {
                for _ in 0..100 {
                    if !matches!(child.try_wait(), Ok(None)) {
                        return;
                    }
                    thread::sleep(Duration::from_millis(100));
                }
                let _ = child.kill();
                let _ = child.wait();
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene::Camera;
    use gpui::{Bounds, point, px, size};
    use image::ImageEncoder;
    #[test]
    fn source_pixels_and_alpha_survive_the_metal_patch_boundary() {
        let rgba =
            image::RgbaImage::from_fn(1025, 2, |x, y| image::Rgba([x as u8, 20, y as u8, 41]));
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(&rgba, 1025, 2, image::ExtendedColorType::Rgba8)
            .unwrap();
        let view = Viewport::high_detail(
            Camera {
                zoom: 8.,
                x: 0.,
                y: 0.,
            },
            Bounds::new(point(px(0.), px(0.)), size(px(1025.), px(2.))),
            1.,
            2.08,
        )
        .unwrap();
        let output = DetailFrame::decode(&png, view, true).unwrap();
        assert_eq!(output.patches.len(), 2);
        assert_eq!(
            output.rgba_sha256.as_deref(),
            Some(format!("{:x}", Sha256::digest(rgba.as_raw())).as_str())
        );
        for patch in output.patches {
            for y in 0..patch.height {
                for x in 0..patch.width {
                    let i = (4 * (y * patch.width + x)) as usize;
                    let [r, g, b, a] = rgba[(x + patch.x, y + patch.y)].0;
                    assert_eq!(&patch.image.as_bytes(0).unwrap()[i..i + 4], &[b, g, r, a]);
                }
            }
        }
        let mut wrong = view;
        wrong.width = 1024;
        assert!(DetailFrame::decode(&png, wrong, false).is_err());
    }
}
