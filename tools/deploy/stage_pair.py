"""Read-only CI inputs for an offline cross-build test. No promotion authority."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from release_archive import REPO, api, extract, require, verify_tenant_receipt

TENANT = ("874a5bcdbd9e9513810a26f83760ced0c8faa296", "52407061189",
          "53d8c66260efc1d71c75390b1ad065d4a99672589af1d9d420224f480797b031")
MODULE = "81b7608fc71ae340ee1325185268fbf5cf655517baf1592e7bc6b7d2060eacc2"


def artifacts(build, review):
    source, run, archive = build
    path = "runs/" + run
    record = api(path)
    require(record["id"] == int(run) and record["run_attempt"] == 1
            and record["status"] == "completed" and record["conclusion"] == "success"
            and record["head_sha"] == source and record["head_branch"] == "main"
            and record["head_repository"]["full_name"] == REPO
            and record["event"] == "push" and record["path"] == ".github/workflows/ci.yml",
            "Expected successful first-attempt main CI")
    pool = api(path + "/artifacts?per_page=100")
    require(len(pool["artifacts"]) == pool["total_count"], "Incomplete artifact list")

    def get(name, pin=None):
        matches = [a for a in pool["artifacts"] if a["name"] == name]
        require(len(matches) == 1 and matches[0]["expired"] is False, "Missing or ambiguous artifact")
        item = matches[0]
        require(type(item["id"]) is int and item["id"] > 0 and 0 < item["size_in_bytes"] < 100 * 1024**2,
                "Invalid artifact metadata")
        require(not pin or item["digest"] == "sha256:" + pin, "Unexpected dist digest")
        data = api(f"artifacts/{item['id']}/zip", True)
        require(item["digest"] == "sha256:" + sha256(data).hexdigest(), "Artifact bytes changed")
        return BytesIO(data)

    return get("dist-" + source, archive), get(review + source + "-1")


def check_game(root, proof, game, expected_tree):
    source, run, archive = game
    require((proof["commit"], proof["run"], proof["archive"]) == (source, run + "-1", archive),
            "Game review identity mismatch")
    plan, report = proof["plan"], proof["report"]
    require(plan["scope"] in ("game-only", "reconcile") and isinstance(plan["staging_apps"], list)
            and isinstance(plan["production_apps"], list) and "t4bs-game" in plan["production_apps"],
            "Game missing from captured plan")
    require(report["status"] == "passed", "Incomplete game review")
    # Earlier paired evidence describes its own build only. This pair still needs a fresh play test.
    for suite, minimum in [("operator-browser.mjs", 54), ("session-browser.mjs", 7)]:
        count = report["counts"][suite]
        require(type(count) is int and count >= minimum, "Incomplete game coverage")

    # Match the directory traversal and compact JSON used by pages-review.mjs snapshot().
    digests = {}

    def visit(folder):
        for path in sorted(folder.iterdir(), key=lambda p: p.name):
            require(path.name.lower() != "functions", "Unexpected Pages input")
            if path.is_dir():
                visit(path)
            else:
                data = path.read_bytes()
                require(data, "Empty Pages file")
                digests["/" + path.relative_to(root).as_posix()] = sha256(data).hexdigest()

    visit(root)
    require({"/_worker.js/index.js", "/_headers", "/_routes.json", "/index.html", "/asset-manifest.json"}
            <= digests.keys(), "Incomplete game files")
    tree = sha256(json.dumps(digests, separators=(",", ":")).encode()).hexdigest()
    require(report["digests"] == digests and report["tree"] == tree == expected_tree, "Game tree mismatch")


def stage_pair(env):
    require(env["GITHUB_ACTIONS"] == "true" and env["GITHUB_REPOSITORY"] == REPO
            and env["GITHUB_REF"] == "refs/heads/main", "Expected main CI staging")
    game = (env["GAME_SOURCE"], env["GAME_RUN"], env["GAME_ARCHIVE"])
    tree = env["GAME_TREE"]
    require(re.fullmatch("[a-f0-9]{40}", game[0]) and re.fullmatch("[1-9][0-9]*", game[1])
            and all(re.fullmatch("[a-f0-9]{64}", pin) for pin in (game[2], tree))
            and game[1] != TENANT[1], "Invalid game pins")
    dest = Path("dist")
    require(not dest.exists() and not dest.is_symlink(), "Expected a fresh checkout")
    with TemporaryDirectory(dir=".") as work:
        apps = Path(work) / "apps"
        apps.mkdir()
        worker = apps / "tenant-site-worker"
        dist, review = artifacts(TENANT, "tenant-product-review-")
        extract(dist, worker, "tenant-site-worker/", "index.js")
        module = worker / "index.js"
        require(sha256(module.read_bytes()).hexdigest() == MODULE, "Unexpected tenant module")
        evidence = Path(work) / "stage-pair"
        extract(review, evidence, single="receipt.json")
        verify_tenant_receipt(evidence / "receipt.json", module, *TENANT[:2], "1")
        dist, review = artifacts(game, "t4bs-review-")
        extract(dist, apps / "t4bs-game", "t4bs-game/")
        extract(review, Path(work) / "game", single="review.json")
        record = Path(work) / "game/review.json"
        check_game(apps / "t4bs-game", json.loads(record.read_bytes()), game, tree)
        record.rename(evidence / "review.json")  # Preserve original scope and historical checks verbatim.
        dest.mkdir()
        (dest / "audit").mkdir()
        evidence.rename(dest / "audit/stage-pair")
        apps.rename(dest / "apps")


if __name__ == "__main__":
    stage_pair(os.environ)
