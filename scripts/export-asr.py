"""One-time, build-only conversion of Turaco's Apache-2.0 ASR checkpoint."""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import onnx
from optimum.exporters.onnx import main_export
from onnxruntime.quantization import QuantType, quantize_dynamic

revision = "23d444a7e1f47e3470616c59b6dbf0cb1ccc88e8"
source = Path(".cache") / revision
source.mkdir(exist_ok=True, parents=True)
target = Path("public/models/turaco-asr-wes-base")
(target / "onnx").mkdir(exist_ok=True, parents=True)
export = source / "export"
for file in ("config.json", "generation_config.json", "model.safetensors", "preprocessor_config.json",
             "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "merges.txt",
             "vocab.json", "normalizer.json", "added_tokens.json", "README.md"):
    dest = source / file
    if not dest.exists():
        url = f"https://huggingface.co/turaco-research/turaco-asr-wes-base/resolve/{revision}/{file}"
        tmp = dest.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "3", url, "-o", str(tmp)], check=True)
        tmp.replace(dest)
    if file not in ("model.safetensors", "vocab.json", "merges.txt", "normalizer.json", "added_tokens.json"):
        shutil.copy(dest, target)
if not (export / "decoder_model_merged.onnx").exists():
    main_export(str(source), export, library_name="transformers", task="automatic-speech-recognition-with-past",
                framework="pt", local_files_only=True, do_validation=False, opset=17)
for name in ("encoder_model", "decoder_model_merged"):
    quantize_dynamic(export / f"{name}.onnx", target / "onnx" / f"{name}_quantized.onnx",
                     weight_type=QuantType.QUInt8, op_types_to_quantize=["MatMul", "Gather"],
                     extra_options={"EnableSubgraph": True})
# Whisper ties its input embeddings to the output projection. ONNX exports both.
# Keep the original projection and let the runtime constant-fold its transpose at load.
decoder = target / "onnx" / "decoder_model_merged_quantized.onnx"
model = onnx.load(decoder)
weights = model.graph.initializer
embedding = next(t for t in weights if list(t.dims) == [51865, 512])
projection = next(t for t in weights if list(t.dims) == [512, 51865])
if not np.array_equal(onnx.numpy_helper.to_array(embedding).T, onnx.numpy_helper.to_array(projection)):
    raise ValueError("Unshared embeddings in this checkpoint")
node = onnx.helper.make_node("Transpose", [projection.name], [embedding.name], perm=[1, 0])
weights.remove(embedding)
model.graph.node.insert(0, node)
onnx.checker.check_model(model)
onnx.save(model, decoder)
(target / "conversion.json").write_text(json.dumps({
    "source": "turaco-research/turaco-asr-wes-base", "revision": revision,
    "modifications": "ONNX export with decoder cache, dynamic 8-bit MatMul and Gather quantization, shared token embeddings.",
    "license": "Apache-2.0",
}, indent=2))
