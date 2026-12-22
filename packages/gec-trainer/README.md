# Korektilo Stage 3 — Local Neural Esperanto GEC Trainer

Builds a 100% clean-room Esperanto Grammar Error Correction (GEC) model trained on public-domain Esperanto literature from **Vikifontaro** (`eo.wikisource.org` — Zamenhof, Kabe, Vallienne, etc.).

## 1. Fetch Public-Domain Corpus & Generate Synthetic Error Pairs
```bash
npm run prepare-data --workspace=packages/gec-trainer
```
This pulls clean Esperanto sentences from `eo.wikisource.org` into `data/clean_sentences.txt` and generates realistic `(corrupted, clean)` training pairs in `data/train.jsonl` and `data/val.jsonl`.

## 2. Fine-Tune `google/byt5-small` & Export Quantized INT8 ONNX
- **On a free Google Colab T4 GPU:** Open `Korektilo_Stage3_Colab.ipynb` in Colab and click **Run all**.
- **On a local NVIDIA GPU:**
  ```bash
  pip install torch transformers datasets accelerate optimum[onnxruntime]
  python train_gec.py --epochs 3 --batch-size 8
  ```

## 3. Install into Korektilo Desktop
Extract the exported `korektilo-gec-int8` folder into `apps/desktop/resources/gec/` (or `%APPDATA%/korektilo/gec/`).
