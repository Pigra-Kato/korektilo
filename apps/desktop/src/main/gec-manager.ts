import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export interface NeuralGecStatus {
  available: boolean;
  modelDir: string | null;
}

/**
 * Optional Stage 3 local quantized ONNX neural GEC model locator.
 * Looks for an exported `korektilo-gec-int8` directory in either:
 *   1. User data directory: <userData>/gec/
 *   2. Packaged app resources: <resourcesPath>/gec/
 */
export function getNeuralGecStatus(): NeuralGecStatus {
  const candidates = [
    path.join(app.getPath('userData'), 'gec'),
    app.isPackaged
      ? path.join(process.resourcesPath, 'gec')
      : path.resolve(__dirname, '../../resources/gec'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(dir) && fs.existsSync(path.join(dir, 'encoder_model_quantized.onnx'))) {
      return { available: true, modelDir: dir };
    }
  }

  return { available: false, modelDir: null };
}
