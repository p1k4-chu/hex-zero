import argparse
import os

import json
import numpy as np
import onnxruntime as ort
import torch
import torch.nn as nn
import torch.nn.functional as F

from model import HexNet


class HexNetExportWrapper(nn.Module):
    """Wraps HexNet so the ONNX model directly outputs softmax probabilities + value."""
    def __init__(self, net: HexNet):
        super().__init__()
        self.net = net

    def forward(self, x: torch.Tensor):
        logits, value = self.net(x)
        probs = F.softmax(logits, dim=-1)
        return probs, value


def main():
    parser = argparse.ArgumentParser(description="Export a trained HexNet checkpoint to ONNX")
    parser.add_argument("checkpoint", help="Path to .pt checkpoint (e.g. checkpoints/hex_5x5_latest.pt)")
    parser.add_argument("-o", "--output", default="web/model.onnx", help="Output .onnx file path")
    args = parser.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu", weights_only=True)
    size = ckpt["board_size"]
    net = HexNet(size, ckpt["blocks"], ckpt["channels"])
    net.load_state_dict(ckpt["model_state"])
    net.eval()

    wrapper = HexNetExportWrapper(net).eval()
    dummy = torch.zeros(1, 2, size, size, dtype=torch.float32)

    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    torch.onnx.export(
        wrapper,
        dummy,
        args.output,
        input_names=["board"],
        output_names=["policy", "value"],
        opset_version=17,
        dynamo=False,
    )

    # Verify ONNX output matches PyTorch output
    with torch.no_grad():
        pt_p, pt_v = wrapper(dummy)

    sess = ort.InferenceSession(args.output, providers=["CPUExecutionProvider"])
    ort_p, ort_v = sess.run(None, {"board": dummy.numpy()})

    max_diff = max(
        float(np.max(np.abs(pt_p.numpy() - ort_p))),
        float(np.max(np.abs(pt_v.numpy() - ort_v))),
    )
    size_kb = os.path.getsize(args.output) / 1024
    print(f"Exported {args.output} ({size_kb:.1f} KB) | board={size}x{size} | max_diff={max_diff:.2e}")

    meta_path = os.path.join(os.path.dirname(args.output) or ".", "model_meta.json")
    with open(meta_path, "w") as f:
        json.dump(
            {
                "board_size": size,
                "blocks": ckpt["blocks"],
                "channels": ckpt["channels"],
                "iter": ckpt.get("iter", 0),
            },
            f,
            indent=2,
        )
    print(f"Wrote {meta_path}")

if __name__ == "__main__":
    main()