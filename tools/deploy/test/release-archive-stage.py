"""Offline exact artifact identity tests. No GitHub or provider calls."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import zipfile

spec = importlib.util.spec_from_file_location("archive", Path(__file__).resolve().parents[1] / "release_archive.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
source = "a" * 40

def blob(name, content):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(name, content)
    return buffer.getvalue()

stage_bytes = blob("index.js", b"synthetic stage module")
ordinary_bytes = blob("tenant-site-worker/index.js", b"synthetic ordinary module")
def entry(name, ident, content):
    return {"name": name, "id": ident, "size_in_bytes": len(content), "expired": False,
            "digest": "sha256:" + hashlib.sha256(content).hexdigest()}
stage = entry("public-stage-" + source, 1, stage_bytes)
ordinary = entry("dist-" + source, 2, ordinary_bytes)
module_bytes = b"synthetic ordinary module"
valid_proof = {"schemaVersion": 1, "scope": "tenant-production-offline",
    "source": source, "run": "123", "attempt": "1",
    "sha256": hashlib.sha256(module_bytes).hexdigest(), "uncompressedBytes": len(module_bytes),
    "publicHosts": 32, "routeChecks": 64, "privateRoutePatterns": 13,
    "total": 66, "screenshots": 132}
proof_bytes = blob("receipt.json", json.dumps(valid_proof))
proof = entry("tenant-product-review-" + source + "-1", 3, proof_bytes)
wrong_bytes = blob("receipt.json", json.dumps({**valid_proof, "sha256": "b" * 64}))
wrong = entry("tenant-product-review-" + source + "-1", 4, wrong_bytes)

def run(target, artifacts, digest, expected=None):
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        event = {"action": "completed", "repository": {"full_name": module.REPO}, "workflow_run": {
            "id": 123, "head_sha": source, "event": "push", "head_branch": "main",
            "head_repository": {"full_name": module.REPO}, "actor": {"id": 23459839},
            "run_attempt": 1, "status": "completed", "conclusion": "success"}}
        event_file = root / "event.json"
        event_file.write_text(json.dumps(event))
        record = {**event["workflow_run"], "path": ".github/workflows/ci.yml"}
        calls = []
        def fake_api(path, binary=False):
            calls.append(path)
            if path == "runs/123": return record
            if path == "runs/123/artifacts?per_page=100": return {"artifacts": artifacts, "total_count": len(artifacts)}
            if path == "artifacts/1/zip" and binary: return stage_bytes
            if path == "artifacts/2/zip" and binary: return ordinary_bytes
            if path == "artifacts/3/zip" and binary: return proof_bytes
            if path == "artifacts/4/zip" and binary: return wrong_bytes
            raise AssertionError("Unexpected archive request")
        module.api = fake_api
        env = {"TARGET": target, "SOURCE": source, "RUN_ID": "123", "ARCHIVE": digest,
               "GITHUB_REF": "refs/heads/main", "GITHUB_REPOSITORY": module.REPO,
               "GITHUB_EVENT_NAME": "workflow_run", "GITHUB_EVENT_PATH": str(event_file),
               "GITHUB_SHA": source, "RUNNER_TEMP": folder}
        if expected is None:
            try:
                module.prepare(env)
            except ValueError:
                assert not (root / "promotion/dist/index.js").exists()
                return
            raise AssertionError("Expected refusal")
        module.prepare(env)
        assert (root / "promotion/dist/index.js").read_bytes() == expected
        assert len([call for call in calls if call.endswith("/zip")]) == (2 if target == "gp-tenant-site" else 1)

run("gp-tenant-site-staging", [stage, ordinary], stage["digest"][7:], b"synthetic stage module")
run("gp-tenant-site-staging", [ordinary], ordinary["digest"][7:])
run("gp-tenant-site", [stage, ordinary], ordinary["digest"][7:])
run("gp-tenant-site", [stage, ordinary, proof], ordinary["digest"][7:], module_bytes)
run("gp-tenant-site", [stage, ordinary, proof, proof], ordinary["digest"][7:])
run("gp-tenant-site", [stage, ordinary, wrong], ordinary["digest"][7:])
run("gp-tenant-site", [stage], stage["digest"][7:])
run("gp-tenant-site-staging", [stage, ordinary], ordinary["digest"][7:])
run("gp-tenant-site-staging", [stage, stage, ordinary], stage["digest"][7:])
