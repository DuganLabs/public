"""Extract only the reviewed main product modules for the private role proof."""

from hashlib import sha256
import json
from pathlib import Path

from stage_pair import MODULE, TENANT, artifacts, check_game, extract, require

GAME = ("37228dccecb97fdfff3fe4ba5d59b8360c87155b", "52419912047",
        "23605b108bdfe2a496df039c2e10e06bddc16fea2c45009af6ce98d62ce3564c")
TREE = "cd63f007368853b3dce57704612b1ad8685c52c5b23f57deb7037cce0b45029b"


def prepare(root):
    root.mkdir(parents=True)
    dist, review = artifacts(GAME, "t4bs-review-")
    extract(dist, root / "game", "t4bs-game/")
    extract(dist, root / "tenant", "tenant-site-worker/", "index.js")
    extract(review, root / "review", single="review.json")
    receipt = json.loads((root / "review/review.json").read_bytes())
    check_game(root / "game", receipt, GAME, TREE)
    require(receipt.get("retainedWorker") == {
        "source": TENANT[0], "run": TENANT[1], "archive": TENANT[2], "sha256": MODULE,
    }, "Unexpected paired Worker provenance")
    require(sha256((root / "tenant/index.js").read_bytes()).hexdigest() == MODULE,
            "Unexpected paired Worker module")
    (root / "tenant/index.js").rename(root / "isolated-role-tenant.bundle.mjs")
    js = root / "game/_worker.js/index.js"
    js.rename(root / "isolated-role-game.bundle.mjs")
    wasm = list((root / "game/_worker.js").glob("*.wasm"))
    require(len(wasm) == 1 and {p.name for p in (root / "game/_worker.js").iterdir()} == {wasm[0].name},
            "Unexpected game Worker modules")
    wasm[0].rename(root / wasm[0].name)


if __name__ == "__main__":
    prepare(Path("dist/isolated-role"))
