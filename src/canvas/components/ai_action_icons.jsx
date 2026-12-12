/**
 * Original 24x24 line icons for the bottom AI toolbar.
 *
 * Every glyph is drawn for this product: the same action id is used by the
 * quick actions on the bar and by the AI groups inside More, so both places
 * render one shared icon through `AiActionIcon`. The set deliberately avoids
 * reusing one wand/star for everything: each icon carries the object it acts on
 * plus one distinguishing mark (mask, frame, motion arc, keyframe, ...).
 *
 * All paths use `currentColor`, a 24x24 viewBox and the design system's 1.5
 * stroke, so the same file stays crisp at 14px in the bar, at 14px in the menu
 * and at 100%/150% DPI.
 */
import PropTypes from "prop-types";

const ICON_PROPS = Object.freeze({
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
  focusable: "false",
});

function Svg({ size = 14, children, ...props }) {
  return (
    <svg
      width={size}
      height={size}
      {...ICON_PROPS}
      {...props}
    >
      {children}
    </svg>
  );
}

Svg.propTypes = {
  size: PropTypes.number,
  children: PropTypes.node,
};

/* Creation ---------------------------------------------------------------- */

const GenImage = (props) => (
  <Svg {...props}>
    <path d="M3.5 8V5.5A1.5 1.5 0 0 1 5 4h2.5M16.5 4H19a1.5 1.5 0 0 1 1.5 1.5V8M20.5 16v2.5A1.5 1.5 0 0 1 19 20h-2.5M7.5 20H5a1.5 1.5 0 0 1-1.5-1.5V16" />
    <path d="M7.5 14.5 10 12l2.5 2.5L15 12l2 2" />
    <circle cx="9" cy="8.5" r="1.2" />
  </Svg>
);

const GenVideo = (props) => (
  <Svg {...props}>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M3 9h18M6.5 6v3M6.5 15v3M17.5 6v3M17.5 15v3" />
    <path d="m10.5 10.5 4 1.5-4 1.5z" />
  </Svg>
);

const GenHtml = (props) => (
  <Svg {...props}>
    <path d="m8 8-4 4 4 4M16 8l4 4-4 4" />
    <path d="M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4Z" opacity=".45" />
  </Svg>
);

const Gen3d = (props) => (
  <Svg {...props}>
    <path d="m12 3 7 4v8l-7 4-7-4V7z" />
    <path d="m5 7 7 4 7-4M12 11v8" />
    <path d="M18.5 3.5v3M17 5h3" />
  </Svg>
);

const WebDesign = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="15" height="12" rx="1.5" />
    <path d="M3 7.5h15M6 5.8h.01M8 5.8h.01" />
    <path d="m12 11 6 3-2.6.9L14 18z" />
  </Svg>
);

const ImageTo3d = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="9" height="8" rx="1" />
    <path d="m5 10 2-2 2 2" />
    <path d="M14 9h2M14 12h2M14 15h2" />
    <path d="m17 5 4 2.2v5L17 15l-4-2.8v-5z" />
    <path d="m13 7.2 4 2.3 4-2.3M17 9.5v5.5" />
  </Svg>
);

const ImageToVideo = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="12" height="9" rx="1.5" />
    <path d="m6 11 2.5-2.5L10 10l1.5-1.5L14 11" />
    <circle cx="7" cy="7" r="1" />
    <path d="M15 9h4.5A1.5 1.5 0 0 1 21 10.5v8A1.5 1.5 0 0 1 19.5 20H8" />
    <path d="m10.5 13.5 3.5 2-3.5 2z" />
    <path d="M5 17v3M8 17v3" />
  </Svg>
);

const VideoToVideo = (props) => (
  <Svg {...props}>
    <rect x="3" y="5" width="7" height="6" rx="1" />
    <rect x="14" y="13" width="7" height="6" rx="1" />
    <path d="M10 8c3 0 4 1 4 4v2" />
    <path d="m12.5 12.5 1.5 1.5 1.5-1.5" />
    <path d="m6 11 2-2-2-2M18 13l-2 2 2 2" opacity=".55" />
  </Svg>
);

const Edit3d = (props) => (
  <Svg {...props}>
    <path d="m11 4 6 3.4v6L11 17l-6-3.6v-6z" />
    <path d="m5 7.4 6 3.4 6-3.4M11 10.8V17" />
    <path d="m16 15 4 4M15 20l-1.5.5L14 19z" />
  </Svg>
);

/* Editing ----------------------------------------------------------------- */

const Redesign = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="15" height="12" rx="1.5" />
    <path d="M3 13.5 7 10l3 3" />
    <path d="M15 14.5 20.5 9M20.5 9l-1.8-.4M20.5 9l.4 1.8" />
    <path d="M15 18.5h5" opacity=".55" />
  </Svg>
);

const Layout = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9h18M9 9v11" />
    <path d="M13 13h4M13 16h4" />
    <path d="m6 18 2-2 2 2" opacity=".55" />
  </Svg>
);

const Restyle = (props) => (
  <Svg {...props}>
    <path d="M4 6h9M4 10h6M4 14h4" />
    <path d="M18.5 8.5a3.5 3.5 0 0 0-5 4.9l3.6 4.3a1.8 1.8 0 0 0 2.7-2.4z" />
    <circle cx="17.4" cy="14.8" r="1.1" />
  </Svg>
);

const EditShape = (props) => (
  <Svg {...props}>
    <path d="m12 4 6 4-6 4-6-4z" />
    <path d="M6 8v8l6 4 6-4V8" opacity=".45" />
    <path d="M14.5 16.5 20 22M19 22l2-2" />
    <rect x="3" y="11" width="2" height="2" rx=".4" />
    <rect x="11" y="18" width="2" height="2" rx=".4" />
  </Svg>
);

const RenderShape = (props) => (
  <Svg {...props}>
    <path d="m12 6 5 3v6l-5 3-5-3V9z" />
    <path d="m7 9 5 3 5-3M12 12v6" />
    <path d="M12 3v1.5M3.5 12H5M19 12h1.5M6 5.5l1 1M18 5.5l-1 1" />
  </Svg>
);

/* Text -------------------------------------------------------------------- */

const Rewrite = (props) => (
  <Svg {...props}>
    <path d="M4 6h9M4 10h6M4 14h4" />
    <path d="M14 18c1-5 4-8 6-8-1 4-2 7-6 8Z" />
    <path d="M14 18l-2 2M20 10l1-1" />
  </Svg>
);

const Polish = (props) => (
  <Svg {...props}>
    <path d="M4 7h8M4 11h6M4 15h5" />
    <path d="M15 14c0-3 2-5 5-5-1 3-2 5-5 5Z" />
    <path d="M15 18h5M17.5 15.5v5" opacity=".55" />
  </Svg>
);

const Translate = (props) => (
  <Svg {...props}>
    <path d="M4 5h7M7.5 5v2.5c0 2.5-1.5 4.5-4 5.5M5 9c1 1.8 2.5 3 5 4" />
    <path d="M14 20l3.5-9 3.5 9M15.2 17h4.6" />
    <path d="M14 5h6" opacity=".55" />
  </Svg>
);

/* Image ------------------------------------------------------------------- */

const RemoveBg = (props) => (
  <Svg {...props}>
    <circle cx="12" cy="8" r="3" />
    <path d="M6 20c.5-4 2.5-6 6-6s5.5 2 6 6" />
    <path d="M3 5V3h2M19 3h2v2M21 19v2h-2M5 21H3v-2" strokeDasharray="2 2.5" />
  </Svg>
);

const Repaint = (props) => (
  <Svg {...props}>
    <path d="m4 17 8-8 3 3-8 8z" />
    <path d="m14 7 3 3M18 4l2 2" />
    <path d="M6 14v4h4" strokeDasharray="2 2.5" />
    <path d="M14 16h6M17 13v6" opacity=".5" />
  </Svg>
);

const Outpaint = (props) => (
  <Svg {...props}>
    <rect x="8" y="8" width="8" height="8" rx="1" />
    <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" strokeDasharray="2 2.5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </Svg>
);

const Upscale = (props) => (
  <Svg {...props}>
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="11" y="3" width="10" height="10" rx="1" />
    <path d="M10 14 17 7M13 7h4v4" />
  </Svg>
);

const Enhance = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M12 8a4 4 0 0 1 0 8 4 4 0 0 1 0-8Z" />
    <path d="M12 8v8" />
    <path d="M6 9h2M6 12h2M6 15h2M16 9h2M16 12h2M16 15h2" opacity=".55" />
  </Svg>
);

const Vectorize = (props) => (
  <Svg {...props}>
    <path d="M4 18C4 10 10 5 20 5" />
    <path d="M4 18 20 5" strokeDasharray="1.5 3" opacity=".55" />
    <rect x="2.5" y="16.5" width="3" height="3" rx=".5" />
    <rect x="18.5" y="3.5" width="3" height="3" rx=".5" />
    <path d="M11 8.5h2M11 13h2" />
  </Svg>
);

const QwenSvg = (props) => (
  <Svg {...props}>
    <path d="M4 17C6 9 12 5 20 6" />
    <circle cx="4" cy="17" r="1.4" />
    <circle cx="20" cy="6" r="1.4" />
    <path d="M14 10a3 3 0 1 0 4 4M18 12l1 2" />
  </Svg>
);

const ImageTo3dQuick = ImageTo3d;

/* Pixel / mask ------------------------------------------------------------ */

const PixelRepaint = (props) => (
  <Svg {...props}>
    <path d="M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4z" opacity=".55" />
    <path d="m12 18 6-6 2 2-6 6z" />
    <path d="M11 11h2v2h-2z" strokeDasharray="1.5 2" />
  </Svg>
);

/* Storyboard -------------------------------------------------------------- */

// Astra (gpt-6.3-astra, one bounded text-only Codex 0.177.1 request) drew this
// 24x24 film-strip/clapper glyph. It was kept only after checking the viewBox,
// currentColor stroke, 1.5 width, allowed elements and 2..22 coordinate range.
const Storyboard = (props) => (
  <Svg {...props}>
    <rect x="2.5" y="3.5" width="19" height="17" rx="2" />
    <path d="M2.5 8h19M8 3.5 5 8m9-4.5L11 8m9-4.5L17 8" />
    <circle cx="8" cy="12.5" r="1.25" />
    <path d="m5.5 17.5 3-2.5 2.5 2 4-4.5 3.5 5" />
  </Svg>
);

/** The small AI mark on the More trigger; a badge, not an action glyph. */
export const AiMoreMark = (props) => (
  <Svg {...props}>
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M12 7.5 13.5 11 17 12l-3.5 1L12 16.5 10.5 13 7 12l3.5-1z" />
  </Svg>
);

AiMoreMark.propTypes = { size: PropTypes.number };

const ICONS = Object.freeze({
  "ai-redesign": Redesign,
  "ai-web-design": WebDesign,
  "ai-layout": Layout,
  "ai-restyle": Restyle,
  "ai-edit-shape": EditShape,
  "ai-render-shape": RenderShape,
  "ai-rewrite": Rewrite,
  "ai-polish": Polish,
  "ai-translate": Translate,
  "ai-remove-bg": RemoveBg,
  "ai-repaint-btn": Repaint,
  "ai-outpaint": Outpaint,
  "ai-upscale": Upscale,
  "ai-enhance": Enhance,
  "ai-vectorize": Vectorize,
  "ai-vectorize-qwen": QwenSvg,
  "ai-image-to-3d": ImageTo3dQuick,
  "image-to-video": ImageToVideo,
  "ai-gen-image": GenImage,
  "ai-gen-video": GenVideo,
  "ai-gen-html": GenHtml,
  "ai-gen-3d": Gen3d,
  "video-to-video": VideoToVideo,
  "ai-edit-3d": Edit3d,
  "ai-sparkle": PixelRepaint,
  "storyboard": Storyboard,
});

/** Every action id that has an original glyph. */
export const AI_ACTION_ICON_IDS = Object.freeze(Object.keys(ICONS));

export function AiActionIcon({ id, size = 14, ...props }) {
  const Glyph = ICONS[id];
  if (!Glyph) return null;
  return <Glyph size={size} {...props} />;
}

AiActionIcon.propTypes = {
  id: PropTypes.string.isRequired,
  size: PropTypes.number,
};

/** Preview data for the icon overview document and its coverage test. */
export const AI_ACTION_ICON_ENTRIES = Object.freeze(
  Object.entries(ICONS).map(([id, Glyph]) => ({ id, Glyph })),
);
