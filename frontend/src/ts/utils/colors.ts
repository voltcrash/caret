export function blendTwoHexColors(
  color1: string,
  color2: string,
  opacity: number,
): string {
  const rgb1 = hexToRgb(color1);
  const rgb2 = hexToRgb(color2);

  if (rgb1 && rgb2) {
    const alpha1 = rgb1.a ?? 1;
    const alpha2 = rgb2.a ?? 1;

    const blendedR = Math.round(rgb1.r * (1 - opacity) + rgb2.r * opacity);
    const blendedG = Math.round(rgb1.g * (1 - opacity) + rgb2.g * opacity);
    const blendedB = Math.round(rgb1.b * (1 - opacity) + rgb2.b * opacity);
    const blendedA = alpha1 * (1 - opacity) + alpha2 * opacity;

    if (rgb1.a !== undefined || rgb2.a !== undefined || blendedA !== 1) {
      return rgbToHex(blendedR, blendedG, blendedB, blendedA);
    } else {
      return rgbToHex(blendedR, blendedG, blendedB);
    }
  } else {
    return "#ff00ffff";
  }
}

export function hexToRgb(hex: string):
  | {
      r: number;
      g: number;
      b: number;
      a?: number;
    }
  | undefined {
  if (
    (hex.length !== 4 &&
      hex.length !== 5 &&
      hex.length !== 7 &&
      hex.length !== 9) ||
    !hex.startsWith("#")
  ) {
    return undefined;
  }
  let r: number;
  let g: number;
  let b: number;
  let a: number | undefined;

  if (hex.length === 4) {
    r = Number(`0x${hex[1]}${hex[1]}`);
    g = Number(`0x${hex[2]}${hex[2]}`);
    b = Number(`0x${hex[3]}${hex[3]}`);
  } else if (hex.length === 5) {
    r = Number(`0x${hex[1]}${hex[1]}`);
    g = Number(`0x${hex[2]}${hex[2]}`);
    b = Number(`0x${hex[3]}${hex[3]}`);
    a = Number(`0x${hex[4]}${hex[4]}`) / 255;
  } else if (hex.length === 7) {
    r = Number(`0x${hex[1]}${hex[2]}`);
    g = Number(`0x${hex[3]}${hex[4]}`);
    b = Number(`0x${hex[5]}${hex[6]}`);
  } else if (hex.length === 9) {
    r = Number(`0x${hex[1]}${hex[2]}`);
    g = Number(`0x${hex[3]}${hex[4]}`);
    b = Number(`0x${hex[5]}${hex[6]}`);
    a = Number(`0x${hex[7]}${hex[8]}`) / 255;
  } else {
    return undefined;
  }

  const result: { r: number; g: number; b: number; a?: number } = { r, g, b };
  if (a !== undefined) {
    result.a = a;
  }
  return result;
}

function rgbToHex(r: number, g: number, b: number, a?: number): string {
  const hexR = Math.round(r).toString(16).padStart(2, "0");
  const hexG = Math.round(g).toString(16).padStart(2, "0");
  const hexB = Math.round(b).toString(16).padStart(2, "0");

  if (a !== undefined) {
    const hexA = Math.round(a * 255)
      .toString(16)
      .padStart(2, "0");
    return `#${hexR}${hexG}${hexB}${hexA}`;
  }

  return `#${hexR}${hexG}${hexB}`;
}

function hexByte(hex: string, first: number, second: number): number {
  return Number(`0x${hex.charAt(first)}${hex.charAt(second)}`);
}

export function hexToHSL(hex: string): {
  hue: number;
  sat: number;
  lgt: number;
  alpha?: number;
  string: string;
} {
  let r: number;
  let g: number;
  let b: number;
  let a: number | undefined;

  if (hex.length === 4) {
    r = hexByte(hex, 1, 1);
    g = hexByte(hex, 2, 2);
    b = hexByte(hex, 3, 3);
  } else if (hex.length === 5) {
    r = hexByte(hex, 1, 1);
    g = hexByte(hex, 2, 2);
    b = hexByte(hex, 3, 3);
    a = hexByte(hex, 4, 4) / 255;
  } else if (hex.length === 7) {
    r = hexByte(hex, 1, 2);
    g = hexByte(hex, 3, 4);
    b = hexByte(hex, 5, 6);
  } else if (hex.length === 9) {
    r = hexByte(hex, 1, 2);
    g = hexByte(hex, 3, 4);
    b = hexByte(hex, 5, 6);
    a = hexByte(hex, 7, 8) / 255;
  } else {
    r = 0x00;
    g = 0x00;
    b = 0x00;
  }

  r /= 255;
  g /= 255;
  b /= 255;
  const cmin = Math.min(r, g, b);
  const cmax = Math.max(r, g, b);
  const delta = cmax - cmin;
  let h = 0;
  let s = 0;
  let l = 0;

  if (delta === 0) h = 0;
  else if (cmax === r) h = ((g - b) / delta) % 6;
  else if (cmax === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;

  h = Math.round(h * 60);

  if (h < 0) h += 360;

  l = (cmax + cmin) / 2;
  s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  s = +(s * 100).toFixed(1);
  l = +(l * 100).toFixed(1);

  const result: {
    hue: number;
    sat: number;
    lgt: number;
    alpha?: number;
    string: string;
  } = {
    hue: h,
    sat: s,
    lgt: l,
    string:
      a !== undefined
        ? `hsla(${h}, ${s}%, ${l}%, ${a.toFixed(3)})`
        : `hsl(${h}, ${s}%, ${l}%)`,
  };

  if (a !== undefined) {
    result.alpha = a;
  }

  return result;
}

export function isColorLight(hex: string): boolean {
  const hsl = hexToHSL(hex);
  return hsl.lgt >= 50;
}

export function isColorDark(hex: string): boolean {
  const hsl = hexToHSL(hex);
  return hsl.lgt < 50;
}
