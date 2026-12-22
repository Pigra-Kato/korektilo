"""
Stage 3: Fine-tune google/byt5-small on clean public-domain Esperanto literature
(Vikifontaro / Zamenhof) with synthetic learner errors, and export a quantized
INT8 ONNX model for 100% local inference inside Korektilo Desktop.

Usage:
  pip install torch transformers datasets optimum[onnxruntime] accelerate
  python train_gec.py --epochs 3 --batch-size 8
"""

import argparse
import json
from pathlib import Path
from datasets import Dataset
from transformers import (
    AutoModelForSeq2SeqLM,
    AutoTokenizer,
    DataCollatorForSeq2Seq,
    Seq2SeqTrainer,
    Seq2SeqTrainingArguments,
)

PREFIX = "korekti: "


def load_jsonl(path: Path) -> Dataset:
    rows = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return Dataset.from_list(rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="google/byt5-small")
    parser.add_argument("--data-dir", default="data")
    parser.add_argument("--out-dir", default="models/korektilo-gec-fp32")
    parser.add_argument("--onnx-dir", default="models/korektilo-gec-int8")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--lr", type=float, default=3e-4)
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    train_ds = load_jsonl(data_dir / "train.jsonl")
    val_ds = load_jsonl(data_dir / "val.jsonl")

    tokenizer = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForSeq2SeqLM.from_pretrained(args.model)

    def preprocess(batch):
        inputs = [PREFIX + x for x in batch["input"]]
        model_inputs = tokenizer(inputs, max_length=256, truncation=True)
        labels = tokenizer(text_target=batch["target"], max_length=256, truncation=True)
        model_inputs["labels"] = labels["input_ids"]
        return model_inputs

    train_tok = train_ds.map(preprocess, batched=True, remove_columns=["input", "target"])
    val_tok = val_ds.map(preprocess, batched=True, remove_columns=["input", "target"])

    training_args = Seq2SeqTrainingArguments(
        output_dir=args.out_dir,
        eval_strategy="epoch",
        save_strategy="epoch",
        learning_rate=args.lr,
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=args.batch_size,
        num_train_epochs=args.epochs,
        weight_decay=0.01,
        logging_steps=50,
        save_total_limit=2,
        predict_with_generate=False,
        bf16=False,
        fp16=False,
        report_to="none",
    )

    trainer = Seq2SeqTrainer(
        model=model,
        args=training_args,
        train_dataset=train_tok,
        eval_dataset=val_tok,
        tokenizer=tokenizer,
        data_collator=DataCollatorForSeq2Seq(tokenizer, model=model),
    )

    trainer.train()
    trainer.save_model(args.out_dir)
    tokenizer.save_pretrained(args.out_dir)
    print(f"Saved fine-tuned ByT5 model to {args.out_dir}")

    # Export to quantized INT8 ONNX for fast, local CPU inference in Korektilo Desktop
    try:
        from optimum.onnxruntime import ORTModelForSeq2SeqLM, ORTQuantizer
        from optimum.onnxruntime.configuration import AutoQuantizationConfig

        onnx_fp32 = Path(args.onnx_dir + "-fp32")
        ort_model = ORTModelForSeq2SeqLM.from_pretrained(args.out_dir, export=True)
        ort_model.save_pretrained(onnx_fp32)
        tokenizer.save_pretrained(onnx_fp32)

        qconfig = AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
        out_int8 = Path(args.onnx_dir)
        out_int8.mkdir(parents=True, exist_ok=True)
        for onnx_file in onnx_fp32.glob("*.onnx"):
            quantizer = ORTQuantizer.from_pretrained(onnx_fp32, file_name=onnx_file.name)
            quantizer.quantize(save_dir=out_int8, quantization_config=qconfig)
        tokenizer.save_pretrained(out_int8)
        print(f"Exported quantized INT8 ONNX model to {out_int8}")
    except Exception as exc:
        print(f"ONNX export skipped (install optimum[onnxruntime] to enable): {exc}")


if __name__ == "__main__":
    main()
