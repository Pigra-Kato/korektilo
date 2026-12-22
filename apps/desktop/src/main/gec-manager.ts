import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { Diagnostic } from '@korektilo/eo-core';

export interface NeuralGecStatus {
  available: boolean;
  loaded: boolean;
  modelDir: string | null;
}

const PREFIX = 'korekti: ';
const PAD_ID = 0n;
const EOS_ID = 1n;
const BYTE_OFFSET = 3;

function encodeByT5(text: string): BigInt64Array {
  const bytes = Buffer.from(PREFIX + text, 'utf8');
  const ids = new BigInt64Array(bytes.length + 1);
  for (let i = 0; i < bytes.length; i++) {
    ids[i] = BigInt(bytes[i] + BYTE_OFFSET);
  }
  ids[bytes.length] = EOS_ID;
  return ids;
}

function decodeByT5(ids: number[]): string {
  const bytes: number[] = [];
  for (const id of ids) {
    if (id === 1) break;
    if (id >= BYTE_OFFSET && id <= 255 + BYTE_OFFSET) {
      bytes.push(id - BYTE_OFFSET);
    }
  }
  return Buffer.from(bytes).toString('utf8').trim();
}

interface WordSpan {
  text: string;
  offset: number;
  length: number;
}

function splitWordsWithOffsets(text: string): WordSpan[] {
  const out: WordSpan[] = [];
  const re = /[a-zA-ZĉĝĥĵŝŭĈĜĤĴŜŬ'-]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ text: m[0], offset: m.index, length: m[0].length });
  }
  return out;
}

/**
 * Diffs an original sentence against the ByT5 corrected sentence and produces
 * word-level diagnostics for clean single-word corrections.
 */
function diffToDiagnostics(original: string, corrected: string, baseOffset: number): Diagnostic[] {
  if (!corrected || corrected === original) return [];
  // Guard against runaway generations
  if (Math.abs(corrected.length - original.length) > Math.max(24, original.length * 0.35)) {
    return [];
  }

  const origWords = splitWordsWithOffsets(original);
  const corrWords = splitWordsWithOffsets(corrected);
  if (origWords.length === 0 || origWords.length !== corrWords.length) {
    // Only emit a whole-sentence suggestion if word count changed slightly (e.g. inserted "estas")
    if (Math.abs(origWords.length - corrWords.length) <= 2 && original.length <= 160) {
      return [
        {
          ruleId: 'EO_NEURAL_GEC',
          category: 'grammar',
          offset: baseOffset,
          length: original.length,
          title: 'Frazsugesto',
          message: `Pli natura aŭ gramatike ĝusta formo: «${corrected}»`,
          replacements: [corrected],
          matchedText: original,
          source: 'local',
        },
      ];
    }
    return [];
  }

  const diags: Diagnostic[] = [];
  for (let i = 0; i < origWords.length; i++) {
    const o = origWords[i];
    const c = corrWords[i];
    if (o.text !== c.text) {
      diags.push({
        ruleId: 'EO_NEURAL_GEC',
        category: 'grammar',
        offset: baseOffset + o.offset,
        length: o.length,
        title: 'Kunteksta sugesto',
        message: `En ĉi tiu kunteksto oni kutime skribas «${c.text}» anstataŭ «${o.text}».`,
        replacements: [c.text],
        matchedText: o.text,
        source: 'local',
      });
    }
  }
  return diags;
}

// Dynamic onnxruntime-node types (kept optional so builds without native ORT still succeed)
interface OrtSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array; dims: number[] }>>;
}
interface OrtModule {
  InferenceSession: { create(modelPath: string, options?: Record<string, unknown>): Promise<OrtSession> };
  Tensor: new (type: string, data: BigInt64Array | Float32Array, dims: number[]) => unknown;
}

export class NeuralGecManager {
  private ort: OrtModule | null = null;
  private encoder: OrtSession | null = null;
  private decoder: OrtSession | null = null;
  private modelDir: string | null = null;
  private loadingPromise: Promise<boolean> | null = null;

  resolveModelDir(): string | null {
    const candidates = [
      path.join(app.getPath('userData'), 'gec'),
      app.isPackaged
        ? path.join(process.resourcesPath, 'gec')
        : path.resolve(__dirname, '../../resources/gec'),
    ];
    for (const dir of candidates) {
      if (
        fs.existsSync(path.join(dir, 'encoder_model_quantized.onnx')) &&
        fs.existsSync(path.join(dir, 'decoder_model_quantized.onnx'))
      ) {
        return dir;
      }
    }
    return null;
  }

  getStatus(): NeuralGecStatus {
    const dir = this.modelDir ?? this.resolveModelDir();
    return {
      available: dir !== null,
      loaded: this.encoder !== null && this.decoder !== null,
      modelDir: dir,
    };
  }

  async ensureLoaded(): Promise<boolean> {
    if (this.encoder && this.decoder) return true;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      try {
        const dir = this.resolveModelDir();
        if (!dir) return false;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const ort = require('onnxruntime-node') as OrtModule;
        const opts = { executionProviders: ['cpu'], intraOpNumThreads: 2 };
        const [enc, dec] = await Promise.all([
          ort.InferenceSession.create(path.join(dir, 'encoder_model_quantized.onnx'), opts),
          ort.InferenceSession.create(path.join(dir, 'decoder_model_quantized.onnx'), opts),
        ]);
        this.ort = ort;
        this.encoder = enc;
        this.decoder = dec;
        this.modelDir = dir;
        return true;
      } catch {
        return false;
      } finally {
        this.loadingPromise = null;
      }
    })();

    return this.loadingPromise;
  }

  async correctSentence(sentence: string): Promise<string | null> {
    const clean = sentence.trim();
    if (clean.length < 8 || clean.length > 220) return null;
    if (!(await this.ensureLoaded()) || !this.ort || !this.encoder || !this.decoder) return null;

    const inputIds = encodeByT5(clean);
    const seqLen = inputIds.length;
    const attnMask = new BigInt64Array(seqLen).fill(1n);

    const encOut = await this.encoder.run({
      input_ids: new this.ort.Tensor('int64', inputIds, [1, seqLen]),
      attention_mask: new this.ort.Tensor('int64', attnMask, [1, seqLen]),
    });
    const hidden = encOut['last_hidden_state'];
    if (!hidden) return null;

    const decIds: bigint[] = [PAD_ID];
    const generated: number[] = [];
    const maxSteps = Math.min(256, seqLen + 20);

    for (let step = 0; step < maxSteps; step++) {
      const decTensor = new this.ort.Tensor('int64', BigInt64Array.from(decIds), [1, decIds.length]);
      const decOut = await this.decoder.run({
        input_ids: decTensor,
        encoder_attention_mask: new this.ort.Tensor('int64', attnMask, [1, seqLen]),
        encoder_hidden_states: hidden,
      });

      const logits = decOut['logits'];
      if (!logits) break;
      const vocabSize = logits.dims[logits.dims.length - 1];
      const offset = (decIds.length - 1) * vocabSize;
      let bestId = 1;
      let bestScore = -Infinity;
      for (let v = 0; v < vocabSize; v++) {
        const val = logits.data[offset + v];
        if (val > bestScore) {
          bestScore = val;
          bestId = v;
        }
      }
      if (bestId === 1) break;
      generated.push(bestId);
      decIds.push(BigInt(bestId));
    }

    return decodeByT5(generated);
  }

  async checkText(text: string): Promise<Diagnostic[]> {
    if (!(await this.ensureLoaded())) return [];
    const results: Diagnostic[] = [];
    const re = /[^.!?\r\n]+[.!?]?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = m[0];
      const leadTrim = raw.length - raw.trimStart().length;
      const sent = raw.trim();
      if (sent.length < 10 || sent.length > 200) continue;
      const corrected = await this.correctSentence(sent);
      if (corrected) {
        results.push(...diffToDiagnostics(sent, corrected, m.index + leadTrim));
      }
    }
    return results;
  }
}
