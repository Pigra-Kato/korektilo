/**
 * Adaptive User Typo Learner.
 *
 * Tracks each user's personal typing habits locally (zero cloud sync):
 *  - Exact word confusion pairs ("vols->volas", "hepi->helpi")
 *  - Frequently dropped characters ("a", "l", "j")
 *  - Frequently doubled/stuttered characters ("s", "e")
 *  - Frequently substituted key pairs ("d->j", "s->n")
 *
 * Used by Korektilo's keyboard-aware spellchecker to rank corrections that
 * match this specific user's real typing patterns #1.
 */

export interface UserTypoProfile {
  pairCounts: Record<string, number>;
  droppedChars: Record<string, number>;
  doubledChars: Record<string, number>;
  charSubs: Record<string, number>;
}

export function createEmptyTypoProfile(): UserTypoProfile {
  return {
    pairCounts: {},
    droppedChars: {},
    doubledChars: {},
    charSubs: {},
  };
}

export function normalizeTypoProfile(raw?: Partial<UserTypoProfile> | null): UserTypoProfile {
  return {
    pairCounts: { ...(raw?.pairCounts ?? {}) },
    droppedChars: { ...(raw?.droppedChars ?? {}) },
    doubledChars: { ...(raw?.doubledChars ?? {}) },
    charSubs: { ...(raw?.charSubs ?? {}) },
  };
}

/**
 * Records a user-accepted correction (`wrong` -> `right`) and updates both
 * word-level and character-level typo habit counts.
 */
export function recordUserCorrection(
  profile: UserTypoProfile,
  wrong: string,
  right: string,
): UserTypoProfile {
  const w = wrong.trim().toLowerCase();
  const r = right.trim().toLowerCase();
  if (!w || !r || w === r || w.includes(' ') || r.includes(' ')) {
    return profile;
  }

  const next = normalizeTypoProfile(profile);
  const pairKey = `${w}->${r}`;
  next.pairCounts[pairKey] = (next.pairCounts[pairKey] ?? 0) + 1;

  // Detect single dropped character (e.g. "vols" -> "volas" => dropped 'a')
  if (r.length === w.length + 1) {
    for (let i = 0; i < r.length; i++) {
      if (r.slice(0, i) + r.slice(i + 1) === w) {
        const ch = r[i];
        next.droppedChars[ch] = (next.droppedChars[ch] ?? 0) + 1;
        break;
      }
    }
  }

  // Detect doubled/stuttered character (e.g. "penssas" -> "pensas" => doubled 's')
  if (w.length > r.length) {
    const collapsed = w.replace(/(.)\1+/g, '$1');
    if (collapsed === r.replace(/(.)\1+/g, '$1')) {
      for (let i = 1; i < w.length; i++) {
        if (w[i] === w[i - 1]) {
          const ch = w[i];
          next.doubledChars[ch] = (next.doubledChars[ch] ?? 0) + 1;
          break;
        }
      }
    }
  }

  // Detect single character substitution (e.g. "alids" -> "aliaj")
  if (w.length === r.length) {
    let diffs = 0;
    let subKey = '';
    for (let i = 0; i < w.length; i++) {
      if (w[i] !== r[i]) {
        diffs++;
        subKey = `${w[i]}->${r[i]}`;
      }
    }
    if (diffs === 1 && subKey) {
      next.charSubs[subKey] = (next.charSubs[subKey] ?? 0) + 1;
    }
  }

  return next;
}

/**
 * Computes a cost discount (0..0.95) for a candidate correction based on
 * the user's learned personal typo profile.
 */
export function getPersonalTypoBonus(
  profile: UserTypoProfile | undefined,
  wrong: string,
  candidate: string,
): number {
  if (!profile) return 0;
  const w = wrong.toLowerCase();
  const c = candidate.toLowerCase();
  let bonus = 0;

  // 1. Exact previously accepted pair (strongest signal)
  const pairCount = profile.pairCounts?.[`${w}->${c}`] ?? 0;
  if (pairCount > 0) {
    bonus += Math.min(0.85, 0.45 + Math.log2(pairCount + 1) * 0.2);
  }

  // 2. Matches user's frequently dropped character
  if (c.length === w.length + 1) {
    for (let i = 0; i < c.length; i++) {
      if (c.slice(0, i) + c.slice(i + 1) === w) {
        const dropCount = profile.droppedChars?.[c[i]] ?? 0;
        if (dropCount > 0) bonus += Math.min(0.28, 0.08 * Math.log2(dropCount + 1));
        break;
      }
    }
  }

  // 3. Matches user's frequently doubled character
  if (w.length > c.length) {
    for (let i = 1; i < w.length; i++) {
      if (w[i] === w[i - 1]) {
        const dblCount = profile.doubledChars?.[w[i]] ?? 0;
        if (dblCount > 0) bonus += Math.min(0.25, 0.08 * Math.log2(dblCount + 1));
        break;
      }
    }
  }

  // 4. Matches user's frequent character substitution
  if (w.length === c.length) {
    for (let i = 0; i < w.length; i++) {
      if (w[i] !== c[i]) {
        const subCount = profile.charSubs?.[`${w[i]}->${c[i]}`] ?? 0;
        if (subCount > 0) bonus += Math.min(0.25, 0.08 * Math.log2(subCount + 1));
      }
    }
  }

  return Math.min(0.95, bonus);
}
