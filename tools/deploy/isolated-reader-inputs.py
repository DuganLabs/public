"""Select only the verified compiled reader pair for the private rehearsal."""
import hashlib
import json
from pathlib import Path

from release_archive import api, extract, require


SOURCE = "7f5f56dfbd548d0b831817187ddfb86e6f718ee4"
RUN = "52428457202"
ARTIFACT = 18104408995
DIGEST = "b793c506d0ad2115916ce150e0eb566528eff9d9c2c4ce9d80378a278ce784c5"
FILES = {
    "tenant-site-worker.mjs": "1381da3838250765f6c67474ee4ba75c2c6f5d9f874b79bf4df0c5b4e6267f11",
    "leads.mjs": "9e5a3fb0421db22211e4ad5592918689a67ed4ea8dc36acf4c5f403a736c70f9",
}


def load():
    run = api("runs/" + RUN)
    require(run["head_sha"] == SOURCE and run["run_attempt"] == 1
            and run["path"] == ".github/workflows/reader-withdrawal-proof.yml"
            and run["status"] == "completed" and run["conclusion"] == "success"
            and run["event"] == "pull_request"
            and run["head_repository"]["full_name"] == "DuganLabs/public", "Unexpected reader proof run")
    listed = api("runs/" + RUN + "/artifacts?per_page=100")
    require(listed["total_count"] == len(listed["artifacts"]), "Incomplete reader artifact list")
    name = "reader-withdrawal-offline-" + SOURCE + "-1"
    rows = [item for item in listed["artifacts"] if item["name"] == name]
    require(len(rows) == 1 and rows[0]["id"] == ARTIFACT and not rows[0]["expired"]
            and rows[0]["digest"] == "sha256:" + DIGEST and rows[0]["size_in_bytes"] < 8_000_000,
            "Reader proof archive changed or expired")
    data = api(f"artifacts/{ARTIFACT}/zip", binary=True)
    require(hashlib.sha256(data).hexdigest() == DIGEST, "Unexpected reader proof archive")
    root = Path("dist")
    root.mkdir(exist_ok=True)
    archive = root / "isolated-reader-inputs.zip"
    archive.write_bytes(data)
    directory = root / "isolated-reader"
    extract(archive, directory)
    require({item.name for item in directory.iterdir()} == {"receipt.json", *FILES},
            "Unexpected files in reader proof archive")
    receipt = json.loads((directory / "receipt.json").read_text(encoding="utf-8"))
    require(receipt["version"] == 1 and receipt["scope"] == "offline-synthetic-reader-withdrawal"
            and receipt["source"] == SOURCE and receipt["run"] == RUN and receipt["attempt"] == "1"
            and len(receipt["modules"]) == len(FILES)
            and set(FILES) == {item["file"] for item in receipt["modules"]}, "Reader proof receipt mismatch")
    for item in receipt["modules"]:
        content = (directory / item["file"]).read_bytes()
        require(item["sha256"] == FILES[item["file"]] == hashlib.sha256(content).hexdigest()
                and item["uncompressedBytes"] == len(content), "Reader proof module mismatch")
    receipt.update({"artifact": ARTIFACT, "archiveSha256": DIGEST})
    (directory / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    load()
