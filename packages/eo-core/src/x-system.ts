/**
 * Bidirectional Esperanto x-system (cx/gx/hx/jx/sx/ux <-> ĉ/ĝ/ĥ/ĵ/ŝ/ŭ)
 * with exact UTF-16 offset mapping so diagnostics computed on Unicode text
 * map cleanly back to the user's original text.
 */

const X_TO_UNI: Record<string, string> = {
  cx: 'ĉ', Cx: 'Ĉ', CX: 'Ĉ', cX: 'ĉ',
  gx: 'ĝ', Gx: 'Ĝ', GX: 'Ĝ', gX: 'ĝ',
  hx: 'ĥ', Hx: 'Ĥ', HX: 'Ĥ', hX: 'ĥ',
  jx: 'ĵ', Jx: 'Ĵ', JX: 'Ĵ', jX: 'ĵ',
  sx: 'ŝ', Sx: 'Ŝ', SX: 'Ŝ', sX: 'ŝ',
  ux: 'ŭ', Ux: 'Ŭ', UX: 'Ŭ', uX: 'ŭ',
};

const UNI_TO_X: Record<string, string> = {
  ĉ: 'cx', Ĉ: 'Cx',
  ĝ: 'gx', Ĝ: 'Gx',
  ĥ: 'hx', Ĥ: 'Hx',
  ĵ: 'jx', Ĵ: 'Jx',
  ŝ: 'sx', Ŝ: 'Sx',
  ŭ: 'ux', Ŭ: 'Ux',
};

export interface XSystemConversion {
  /** Text with x-digraphs converted to Unicode Esperanto letters */
  unicode: string;
  /** Whether any x-digraphs were actually present in the input */
  hadXSystem: boolean;
  /**
   * Maps each index i in `unicode` (0..unicode.length) to the corresponding
   * index in the original string.
   */
  toOriginalOffset: number[];
}

const X_DIGRAPH_RE = /[cghjsuCGHJSU][xX]/;

export function hasXSystemDigraphs(text: string): boolean {
  return X_DIGRAPH_RE.test(text);
}

/**
 * Converts x-system digraphs to Unicode while recording an exact offset map.
 * Escaped double-x (e.g. "cxx" -> "cx") is left untouched as literal x.
 */
export function xSystemToUnicode(text: string): XSystemConversion {
  if (!X_DIGRAPH_RE.test(text)) {
    const map = new Array<number>(text.length + 1);
    for (let i = 0; i <= text.length; i++) map[i] = i;
    return { unicode: text, hadXSystem: false, toOriginalOffset: map };
  }

  let out = '';
  const toOriginalOffset: number[] = [];
  let hadXSystem = false;

  for (let i = 0; i < text.length; ) {
    const pair = text.slice(i, i + 2);
    const mapped = X_TO_UNI[pair];
    if (mapped) {
      // Avoid converting obvious English/URL words containing ux/ex/ax etc.
      // Note: 'u' + 'x' in Esperanto only occurs after 'a' or 'e' (aux, eux), or as standalone.
      const prev = i > 0 ? text[i - 1].toLowerCase() : '';
      const isUx = pair[0].toLowerCase() === 'u';
      if (isUx && prev !== 'a' && prev !== 'e' && prev !== '') {
        toOriginalOffset.push(i);
        out += text[i];
        i += 1;
        continue;
      }
      toOriginalOffset.push(i);
      out += mapped;
      hadXSystem = true;
      i += 2;
    } else {
      toOriginalOffset.push(i);
      out += text[i];
      i += 1;
    }
  }
  toOriginalOffset.push(text.length);

  return { unicode: out, hadXSystem, toOriginalOffset };
}

/**
 * Converts Unicode Esperanto letters back to x-system (useful when offering
 * replacements inside a field where the user is typing in x-system).
 */
export function unicodeToXSystem(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += UNI_TO_X[ch] ?? ch;
  }
  return out;
}

/**
 * Maps a [offset, length] span from Unicode space back to original x-system space.
 */
export function mapSpanToOriginal(
  offset: number,
  length: number,
  toOriginalOffset: number[],
): { offset: number; length: number } {
  const clampedStart = Math.max(0, Math.min(offset, toOriginalOffset.length - 1));
  const clampedEnd = Math.max(clampedStart, Math.min(offset + length, toOriginalOffset.length - 1));
  const origStart = toOriginalOffset[clampedStart];
  const origEnd = toOriginalOffset[clampedEnd];
  return { offset: origStart, length: Math.max(0, origEnd - origStart) };
}
