"""Reproduce the Small V3 browser weights. Not required for normal builds."""
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import onnx
from onnx import helper, numpy_helper
from optimum.exporters.onnx import main_export
from onnxruntime.quantization import QuantType, quantize_dynamic

name = "turaco-asr-wes-small-v3"
repo = f"turaco-research/{name}"
revision = "01caa748e1d0d95835a85fc1a6979119787733d3"
checksum = "63a1903515afad6774797a8dc9366dadab923619b973d6a28af68fa308f0e266"
source = Path(".cache") / revision
source.mkdir(exist_ok=True, parents=True)
target = Path("public/models") / name
(target / "onnx").mkdir(exist_ok=True, parents=True)
export = source / "export"
for file in ("config.json", "generation_config.json", "model.safetensors", "preprocessor_config.json",
             "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "merges.txt",
             "vocab.json", "normalizer.json", "added_tokens.json", "README.md"):
    dest = source / file
    if not dest.exists():
        url = f"https://huggingface.co/{repo}/resolve/{revision}/{file}"
        tmp = dest.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "3", url, "-o", str(tmp)], check=True)
        tmp.replace(dest)
    if file not in ("model.safetensors", "vocab.json", "merges.txt", "normalizer.json", "added_tokens.json"):
        shutil.copy(dest, target)
with (source / "model.safetensors").open("rb") as weights:
    if hashlib.file_digest(weights, "sha256").hexdigest() != checksum:
        raise ValueError("Unexpected Small V3 checkpoint")
if not (export / "decoder_model_merged.onnx").exists():
    main_export(str(source), export, library_name="transformers", task="automatic-speech-recognition-with-past",
                framework="pt", local_files_only=True, do_validation=False, opset=17)


def dynamic_encoder(graph):
    # The stock export always computes 30 seconds. Keep the learned positions
    # corresponding to the actual post-convolution time axis of this utterance.
    graph.input[0].type.tensor_type.shape.dim[2].dim_param = "mel_frames"
    graph.output[0].type.tensor_type.shape.dim[1].dim_param = "encoder_sequence_length"
    positions = next(t.name for t in graph.initializer if list(t.dims) == [1500, 768])
    index = next(i for i, n in enumerate(graph.node) if n.op_type == "Add" and n.input[1] == positions)
    add = graph.node[index]
    for key in ["pos_start", "pos_axis"]:
        graph.initializer.append(numpy_helper.from_array(np.array([0], dtype=np.int64), key))
    size = helper.make_node("Shape", [add.input[0]], ["pos_end"], start=1, end=2)
    crop = helper.make_node("Slice", [positions, "pos_start", "pos_end", "pos_axis"], ["positions"])
    add.input[1] = "positions"
    graph.node.insert(index, size)
    graph.node.insert(index + 1, crop)
    del graph.value_info[:]


def share_embeddings(graph):
    # Whisper ties token embeddings to the output projection. Avoid shipping both.
    weights = graph.initializer
    embedding = next(t for t in weights if list(t.dims) == [51865, 768])
    projection = next(t for t in weights if list(t.dims) == [768, 51865])
    if not np.array_equal(numpy_helper.to_array(embedding).T, numpy_helper.to_array(projection)):
        raise ValueError("Unshared embeddings in this checkpoint")
    node = helper.make_node("Transpose", [projection.name], [embedding.name], perm=[1, 0])
    weights.remove(embedding)
    graph.node.insert(0, node)


def convert(component, optimize):
    filename = f"{component}_quantized.onnx"
    path = export / filename
    quantize_dynamic(export / f"{component}.onnx", path, weight_type=QuantType.QUInt8,
                     op_types_to_quantize=["MatMul", "Gather"], extra_options={"EnableSubgraph": True})
    model = onnx.load(path)
    optimize(model.graph)
    onnx.checker.check_model(model)
    onnx.save(model, path)
    # Keep each static file below 50 MiB, including the 150+ MB decoder.
    parts = []
    with path.open("rb") as src:
        while chunk := src.read(40 * 1024 * 1024):
            part = f"{filename}.part{len(parts)}"
            (target / "onnx" / part).write_bytes(chunk)
            parts.append(dict(file=part, bytes=len(chunk), sha256=hashlib.sha256(chunk).hexdigest()))
    return filename, parts


files = dict([convert("encoder_model", dynamic_encoder), convert("decoder_model_merged", share_embeddings)])
(target / "conversion.json").write_text(json.dumps({
    "source": repo, "revision": revision,
    "modifications": "ONNX export with variable time axis, cached decoder, 8-bit MatMul and Gather, shared embeddings.",
    "files": files,
}, indent=2) + "\n")
