use gpui::RenderImage;
use image::{Frame, ImageDecoder, codecs::png::PngDecoder};
use std::{fs::File, io::BufReader, path::Path, sync::Arc};

use crate::scene::Tile;

pub type Key = (usize, usize);
pub const CACHE_BYTES: usize = 128 * 1024 * 1024;

pub struct Image {
    pub data: Arc<RenderImage>,
    pub guard: Arc<RenderImage>,
    pub source_size: (u32, u32),
    pub bytes: usize,
    pub used: u64,
}

pub fn expected_size(tile: &Tile, scale: f32) -> (u32, u32) {
    (
        (tile.rect.width * scale).round().max(1.0) as u32,
        (tile.rect.height * scale).round().max(1.0) as u32,
    )
}

pub fn max_bytes(tile: &Tile, scale: f32) -> u64 {
    let (w, h) = expected_size(tile, scale);
    // The export may round a fractional edge up by one pixel.
    let (w, h) = (u64::from(w) + 1, u64::from(h) + 1);
    w.saturating_mul(h)
        .saturating_add((w + 2).saturating_mul(h + 2))
        .saturating_mul(4)
}

fn with_guard(src: &image::RgbaImage) -> image::RgbaImage {
    let (w, h) = src.dimensions();
    let mut guard = image::RgbaImage::new(w + 2, h + 2);
    let width = w as usize * 4;
    let stride = width + 8;
    for (target_y, row) in guard.chunks_exact_mut(stride).enumerate() {
        let source_y = target_y.saturating_sub(1).min(h as usize - 1);
        let source = &src.as_raw()[source_y * width..(source_y + 1) * width];
        row[..4].copy_from_slice(&source[..4]);
        row[4..4 + width].copy_from_slice(source);
        row[4 + width..].copy_from_slice(&source[width - 4..]);
    }
    guard
}

pub fn load(path: &Path, expected: (u32, u32)) -> Result<Image, String> {
    let fail = |e: &dyn std::fmt::Display| format!("{}: {e}", path.display());
    let input = File::open(path).map_err(|e| fail(&e))?;
    let decoder = PngDecoder::new(BufReader::new(input)).map_err(|e| fail(&e))?;
    let (w, h) = decoder.dimensions();
    if w > 4096 || h > 4096 || w.abs_diff(expected.0) > 1 || h.abs_diff(expected.1) > 1 {
        return Err(format!(
            "{}: PNG size {w}×{h} disagrees with tile {:?} or exceeds 4096",
            path.display(),
            expected
        ));
    }
    let mut pixels = image::DynamicImage::from_decoder(decoder)
        .map_err(|e| fail(&e))?
        .into_rgba8();
    for pixel in pixels.pixels_mut() {
        pixel.0.swap(0, 2);
    }
    let guard = with_guard(&pixels);
    let bytes = pixels.len() + guard.len();
    Ok(Image {
        data: Arc::new(RenderImage::new([Frame::new(pixels)])),
        guard: Arc::new(RenderImage::new([Frame::new(guard)])),
        source_size: (w, h),
        bytes,
        used: 0,
    })
}

#[test]
fn atlas_guard_extends_edges_and_corners_with_original_alpha() {
    let tile = image::RgbaImage::from_fn(2, 2, |x, y| {
        image::Rgba([20 * x as u8, 30 * y as u8, 11, 40 * (x + y) as u8])
    });
    let padded = with_guard(&tile);
    for y in 0u32..4 {
        for x in 0u32..4 {
            assert_eq!(
                padded.get_pixel(x, y),
                tile.get_pixel(x.saturating_sub(1).min(1), y.saturating_sub(1).min(1))
            );
        }
    }
}
