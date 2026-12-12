// Common 64-unit artwork for the panel, composer and live canvas cursor.
const SHAPE_PATHS = {
  octagon: "M32 2 53 11 62 32 53 53 32 62 11 53 2 32 11 11Z",
  wedge: "M4 32 57 2 57 62Z",
  circle: "M32 2 A30 30 0 1 1 32 62 A30 30 0 1 1 32 2",
  triangle: "M7 3 62 32 7 61Z",
  hexagon: "M32 2 59 17 59 47 32 62 5 47 5 17Z",
  square: "M5 5H59V59H5Z",
  squircle: "M32 4Q60 4 60 32Q60 60 32 60Q4 60 4 32Q4 4 32 4Z",
  blob:
    "M 32 7 C 50 7 59 15 58 31 C 57 46 47 56 32 56 C 17 56 7 46 6 31 C 5 15 14 7 32 7 Z",
  ghost:
    "M 32 6 C 48 6 54 16 54 32 L 54 54 C 54 57 50 58 48 55.5 C 46 53 43 53 41 55.5 C 39 58 35 58 33 55.5 C 32.3 54.7 31.7 54.7 31 55.5 C 29 58 25 58 23 55.5 C 21 53 18 53 16 55.5 C 14 58 10 57 10 54 L 10 32 C 10 16 16 6 32 6 Z",
};

// The pupil is the visible intersection of a disk and the almond.
// Keeping both outlines local to the eye avoids per-instance SVG mask IDs.
const EYE = "M-14 0 A15 15 0 0 1 14 0 A15 15 0 0 1 -14 0Z";
const PUPIL = "M-14 0 A15 15 0 0 1 -2 -9.48 A12 12 0 0 1 -2 9.48 A15 15 0 0 1 -14 0Z";
const PURPLE = "#A640FF";
const ROLES = {
  Voo:  { shape: "circle", x: 20, y: 32, mark: "M29 47 36 43 36 51Z", accent: "#00FF00" },
  Mint: { shape: "octagon", x: 32, y: 24, mark: "M32 37 26 47 38 47Z", accent: PURPLE },
  Mono: { shape: "wedge", x: 46, y: 32, right: true, mark: "M17 20 Q23 14 29 20 L23 26Z", accent: PURPLE },
  Hex:  { x: 32, y: 24, right: true, mark: "M26 38 38 38 32 48Z" },
  Milo: { x: 32, y: 27, mark: "M27 40 37 40 32 47Z", accent: PURPLE },
  Blue: { shape: "square", x: 41, y: 29, right: true, mark: "M28 43 20 38 20 48Z", accent: "#80FF80" },
  Pip:  { x: 20, y: 32, mark: "M40 27 48 32 40 37Z" },
};

export function botArtwork({ shape = "squircle", color = PURPLE, eyeStyle, codename, isCustom }) {
  const role = !isCustom && Object.hasOwn(ROLES, codename) ? ROLES[codename] : null;
  const triangle = shape === "triangle";
  const x = role?.x ?? (triangle ? 22 : 32);
  const y = role?.y ?? (triangle ? 32 : 26);
  const right = role ? role.right : eyeStyle === "angled";
  return {
    body: SHAPE_PATHS[role?.shape ?? shape] || SHAPE_PATHS.squircle,
    color, x, y, direction: right ? -1 : 1,
    eye: EYE,
    pupil: !role && eyeStyle === "square" ? "M-6 -6H6V6H-6Z"
      : !role && eyeStyle === "sleepy" ? "M-10 0Q0 9 10 0Q0 16 -10 0Z" : PUPIL,
    mark: role?.mark ?? (triangle ? "M39 28 46 32 39 36Z" : "M27 39 37 39 32 47Z"),
    accent: role?.accent ?? "#000000",
  };
}
