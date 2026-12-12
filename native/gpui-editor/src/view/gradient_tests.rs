//! Native file and pixel regressions. No window, WebView or model is involved.
use super::*;

const DRAGGED: &str = "linear-gradient(135deg, #ff0000 10%, #00ff0080 40%, #00ff0080 60%, #0000ff 90%) /* voo-gradient-line: 20% 50% 80% 50% */";

fn scene(fill: &str) -> Document {
    let mut document = Document::new(120.0, 60.0);
    document.background_color = "#ffffff".into();
    let mut node = Node::rect(10.0, 10.0, 100.0, 40.0);
    node.fill = Some(fill.into());
    document.add(node);
    document
}

fn render(document: &Document) -> image::RgbaImage {
    let png = document_to_png(document, &[], 1.0).unwrap();
    image::load_from_memory(&png).unwrap().to_rgba8()
}

fn pixel(image: &image::RgbaImage, x: u32, y: u32, expected: [u8; 4]) {
    let actual = image.get_pixel(x, y).0;
    assert!(
        actual.iter().zip(expected).all(|(a, b)| a.abs_diff(b) <= 1),
        "({x},{y}) got {actual:?}, expected {expected:?}"
    );
}

fn check_dragged(document: &Document) {
    let image = render(document);
    assert_eq!(image.dimensions(), (120, 60));
    pixel(&image, 35, 30, [255, 0, 0, 255]);
    pixel(&image, 60, 30, [127, 255, 127, 255]);
    pixel(&image, 84, 30, [0, 0, 255, 255]);
}

fn reopen(document: Document, label: &str) -> Document {
    let path =
        std::env::temp_dir().join(format!("voo-gradient-{label}-{}.voo", std::process::id()));
    let project = Project {
        document,
        path: path.clone(),
        assets: vec![],
    };
    project.save_guarded(None).unwrap();
    let reopened = Project::open(&path).unwrap();
    std::fs::remove_file(path).unwrap();
    reopened.document
}

#[test]
fn dragged_file_svg_png_roundtrip() {
    let reopened = reopen(scene(DRAGGED), "dragged");
    assert_eq!(reopened.nodes[0].fill.as_deref(), Some(DRAGGED));
    let svg = document_to_svg(&reopened, &[]);
    check_dragged(&reopened);
    assert_eq!(svg.matches("<stop ").count(), 4, "{svg}");
    assert!(svg.contains("stop-opacity="));
    let (imported, _) = svg_import::import_svg(&svg).unwrap();
    check_dragged(&imported);
}

#[test]
fn import_preserves_offset_and_translucent_middle_stops() {
    let (source, _) =
        svg_import::import_svg(include_str!("../../tests/fixtures/gradient.svg")).unwrap();
    let document = reopen(source, "svg");
    let svg = document_to_svg(&document, &[]);
    assert_eq!(svg.matches("<stop ").count(), 4, "{svg}");
    for offset in [0.1, 0.4, 0.6, 0.9] {
        assert!(svg.contains(&format!("offset=\"{offset}\"")), "{svg}");
    }
    check_dragged(&document);
    let png = document_to_png(&document, &[], 2.0).unwrap();
    let image = image::load_from_memory(&png).unwrap().to_rgba8();
    assert_eq!(image.dimensions(), (240, 120));
    pixel(&image, 70, 60, [255, 0, 0, 255]);
    pixel(&image, 120, 60, [127, 255, 127, 255]);
    pixel(&image, 168, 60, [0, 0, 255, 255]);
}

#[test]
fn diagonal_endpoints_project_in_pixels_on_wide_nodes() {
    let document =
        scene("linear-gradient(90deg, #000, #fff) /* voo-gradient-line: 0% 0% 100% 100% */");
    let svg = document_to_svg(&document, &[]);
    let (imported, _) = svg_import::import_svg(&svg).unwrap();
    for doc in [&document, &imported] {
        let image = render(doc);
        // At pixel centres, t = dot(p - start, [100, 40]) / 11600.
        pixel(&image, 30, 40, [72, 72, 72, 255]);
        pixel(&image, 90, 20, [186, 186, 186, 255]);
    }
}

#[test]
fn transformed_object_gradient_preserves_its_projection() {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/>
        </linearGradient></defs>
        <g transform="translate(10 10) scale(2 1)"><rect width="50" height="40" fill="url(#g)"/></g>
    </svg>"##;
    let (document, _) = svg_import::import_svg(svg).unwrap();
    // Object bounding box projection is (x / 100 + y / 40) / 2.
    pixel(&render(&document), 30, 40, [123, 123, 123, 255]);
}

#[test]
fn user_space_transform_offsets_the_ramp() {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60">
        <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" gradientTransform="translate(25 0)"
                x1="0" y1="0" x2="50" y2="0">
          <stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/>
        </linearGradient></defs>
        <rect x="10" y="10" width="100" height="40" fill="url(#g)"/>
    </svg>"##;
    let (document, _) = svg_import::import_svg(svg).unwrap();
    let image = render(&document);
    pixel(&image, 20, 30, [0, 0, 0, 255]);
    pixel(&image, 50, 30, [130, 130, 130, 255]);
    pixel(&image, 80, 30, [255, 255, 255, 255]);
}

#[test]
fn stop_alpha_composes_with_node_opacity() {
    let mut document = scene("linear-gradient(90deg, rgba(20, 80, 180, 0.5), #1450b480)");
    document.background_color = "#00000000".into();
    document.nodes[0].opacity = 0.5;
    let image = render(&document);
    pixel(&image, 40, 30, [20, 80, 180, 64]);
}

#[test]
fn invalid_numbers_and_incomplete_lines_are_rejected() {
    for invalid in [
        "linear-gradient(NaNdeg, #000, #fff)",
        "linear-gradient(90deg, #000 inf%, #fff)",
        "linear-gradient(90deg, #000, bad-stop, #fff)",
        "linear-gradient(90deg, #000 30%%, #fff)",
        "linear-gradient(90deg, rgba(1,2,3,NaN), #fff)",
        "linear-gradient(#123, #abc) /* voo-gradient-line: 0% 50% */",
        "linear-gradient(#123, #abc) /* voo-gradient-line: 0% 50% NaN% 50% */",
        "linear-gradient(#123, #abc) /* voo-gradient-line: 0% 50% 0% 50% */",
    ] {
        assert!(parse_linear_gradient(invalid).is_none(), "{invalid}");
        let svg = document_to_svg(&scene(invalid), &[]);
        assert!(
            !svg.contains("linear-gradient("),
            "invalid SVG paint: {svg}"
        );
    }
}

#[test]
fn implicit_offsets_and_alpha_in_fill_stack() {
    let mut document = scene("#123456");
    document.nodes[0].extra.insert(
        "fills".into(),
        serde_json::json!([
            {"fill":"linear-gradient(#fff, #000)", "visible":false},
            {"fill":"linear-gradient(90deg, #f00 20%, #0f08, #00f 80%)"}
        ]),
    );
    let svg = document_to_svg(&document, &[]);
    assert!(
        svg.contains("offset=\"0.5\" stop-color=\"#00ff00\""),
        "{svg}"
    );
    assert_eq!(svg.matches("<stop ").count(), 3);
}

#[test]
fn shifted_line_can_extend_outside_the_box() {
    let document =
        scene("linear-gradient(0deg, #000, #fff) /* voo-gradient-line: -25% 50% 75% 50% */");
    pixel(&render(&document), 35, 30, [129, 129, 129, 255]);
}

#[test]
fn angle_only_retains_intermediate_stops() {
    let document = scene("linear-gradient(90deg, #f00, #0f0 35%, #0f0 65%, #00f)");
    let image = render(&document);
    pixel(&image, 13, 30, [230, 25, 0, 255]);
    pixel(&image, 60, 30, [0, 255, 0, 255]);
    pixel(&image, 106, 30, [0, 25, 230, 255]);
}
