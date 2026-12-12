// Common 64-unit artwork for the panel, composer and live canvas cursor.
const SHAPE_PATHS = {
  voo: "M3 17 Q2 4 11 6 L29 13 Q32 14 35 13 L53 6 Q62 4 61 17 L59 39 Q59 45 53 49 L36 59 Q32 61 28 59 L11 49 Q5 45 5 39 Z",
  circle: "M32 4 A28 28 0 1 1 32 60 A28 28 0 1 1 32 4",
  squircle:
    "M 32 4 C 52 4 60 12 60 32 C 60 52 52 60 32 60 C 12 60 4 52 4 32 C 4 12 12 4 32 4 Z",
  blob:
    "M 32 7 C 50 7 59 15 58 31 C 57 46 47 56 32 56 C 17 56 7 46 6 31 C 5 15 14 7 32 7 Z",
  ghost:
    "M 32 6 C 48 6 54 16 54 32 L 54 54 C 54 57 50 58 48 55.5 C 46 53 43 53 41 55.5 C 39 58 35 58 33 55.5 C 32.3 54.7 31.7 54.7 31 55.5 C 29 58 25 58 23 55.5 C 21 53 18 53 16 55.5 C 14 58 10 57 10 54 L 10 32 C 10 16 16 6 32 6 Z",
  triangle:
    "M7 16 Q7 3 19 8 L56 25 Q66 31 56 38 L19 56 Q7 62 7 48 Z",
  hexagon:
    "M 28.5 5.8 C 30.7 4.5 33.3 4.5 35.5 5.8 L 53.5 16.2 C 55.7 17.5 57 19.8 57 22.3 L 57 41.7 C 57 44.2 55.7 46.5 53.5 47.8 L 35.5 58.2 C 33.3 59.5 30.7 59.5 28.5 58.2 L 10.5 47.8 C 8.3 46.5 7 44.2 7 41.7 L 7 22.3 C 7 19.8 8.3 17.5 10.5 16.2 Z",
};

const EYES = {
  angled: "M19 26 A3.5 3.5 0 0 1 26 24 L29 33 A3.5 3.5 0 0 1 22 35 Z M38 24 A3.5 3.5 0 0 1 45 26 L42 35 A3.5 3.5 0 0 1 35 33 Z",
  square: "M20 26 H28 V34 H20 Z M36 26 H44 V34 H36 Z",
  sleepy: "M18 28 Q23 35 28 28 M36 28 Q41 35 46 28",
  round: "M19 29 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 M35 29 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0",
};

export function botArtwork({ shape, color, eyeStyle, eyeColor, codename }) {
  const lead = codename === "Voo" && shape === "squircle" && eyeStyle === "angled";
  const pip = shape === "triangle";
  return {
    body: lead ? SHAPE_PATHS.voo : SHAPE_PATHS[shape] || SHAPE_PATHS.squircle,
    color,
    visor: pip
      ? "M12 31 Q12 20 22 20 L36 22 Q46 23 46 32 Q46 41 36 42 L22 44 Q12 44 12 33 Z"
      : "M12 29 C12 19 20 16 28 19 Q32 21 36 19 C44 16 52 19 52 29 C52 39 44 43 36 40 Q32 38 28 40 C20 43 12 39 12 29 Z",
    eyes: EYES[eyeStyle] || EYES.round,
    eyeColor: lead ? "#b2ffd6" : eyeColor,
    visorColor: ["#181818", "#171717"].includes(eyeColor) ? "#FFFFFF" : "#171717",
    sleepy: eyeStyle === "sleepy",
    dx: pip ? -4 : 0,
    dy: pip ? 3 : 0,
  };
}
