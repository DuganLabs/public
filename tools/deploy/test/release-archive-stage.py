"""Offline exact artifact identity tests. No GitHub or provider calls."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
from subprocess import CalledProcessError, TimeoutExpired
import tempfile
from unittest.mock import patch as mock_patch
import zipfile

spec = importlib.util.spec_from_file_location("archive", Path(__file__).resolve().parents[1] / "release_archive.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
source = "a" * 40
provenance = {"id": 123, "head_sha": source, "head_branch": "main"}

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
stage = {**entry("public-stage-" + source, 1, stage_bytes), "workflow_run": provenance}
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

def run(target, artifacts, digest, expected=None, *, manual=False, downloads=None, workflow=None, owner=True,
        env_patch=None, build_patch=None, event_patch=None, main_proof=None, require_proof=False):
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        event = {"action": "completed", "repository": {"full_name": module.REPO}, "workflow_run": {
            "id": 123, "head_sha": source, "event": "push", "head_branch": "main",
            "head_repository": {"full_name": module.REPO}, "actor": {"id": 23459839},
            "run_attempt": 1, "status": "completed", "conclusion": "success",
            **(event_patch or {})}}
        event_file = root / "event.json"
        event_file.write_text(json.dumps(event))
        path = workflow or ("greenput" if target.startswith("greenput-") else "ci")
        record = {**event["workflow_run"], "path": f".github/workflows/{path}.yml", **(build_patch or {})}
        calls = []
        def fake_api(path, binary=False):
            calls.append(path)
            if path == "runs/123": return record
            if path == "runs/123/artifacts?per_page=100": return {"artifacts": artifacts, "total_count": len(artifacts)}
            if path == "artifacts/1/zip" and binary: return stage_bytes
            if path == "artifacts/2/zip" and binary: return ordinary_bytes
            if path == "artifacts/3/zip" and binary: return proof_bytes
            if path == "artifacts/4/zip" and binary: return wrong_bytes
            if binary and downloads and path in downloads: return downloads[path]
            raise AssertionError("Unexpected archive request")
        module.api = fake_api
        env = {"TARGET": target, "SOURCE": source, "RUN_ID": "123", "ARCHIVE": digest,
               "GITHUB_REF": "refs/heads/main", "GITHUB_REPOSITORY": module.REPO,
               "GITHUB_EVENT_NAME": "workflow_dispatch" if manual else "workflow_run", "GITHUB_EVENT_PATH": str(event_file),
               "GITHUB_ACTOR_ID": "23459839" if owner else "99",
               "GITHUB_SHA": source, "GITHUB_RUN_ATTEMPT": "1", "RUNNER_TEMP": folder,
               "PREVIOUS": "11111111-1111-1111-1111-111111111111", **(env_patch or {})}
        def prove(command, **settings):
            verifier = Path(module.__file__).resolve().with_name("auto-release.mjs")
            assert command == ["node", str(verifier), "verify-main", target, source, env["GITHUB_SHA"]]
            assert settings["check"] and settings["cwd"] == verifier.parents[2]
            assert calls == []
            if main_proof is None:
                raise OSError("Verifier unavailable")
            if main_proof == "timeout":
                raise TimeoutExpired(command, settings["timeout"])
            if main_proof is False:
                raise CalledProcessError(1, command)
        with mock_patch.object(module.subprocess, "run", side_effect=prove) as verifier:
            if expected is None:
                try:
                    module.prepare(env)
                except ValueError:
                    assert not (root / "promotion/dist/index.js").exists()
                    if require_proof and main_proof is not True:
                        assert calls == []
                else:
                    raise AssertionError("Expected refusal")
            else:
                module.prepare(env)
            assert verifier.call_count == int(require_proof)
        if expected is None:
            return
        assert (root / "promotion/dist/index.js").read_bytes() == expected
        assert len([call for call in calls if call.endswith("/zip")]) == (2 if target == "gp-tenant-site" else 1)
        if target in ("greenput-marketing", "greenput-tenant", "dl-leads"):
            filename = target.split("-")[-1] + "-module.json"
            receipt = json.loads((root / "promotion" / filename).read_text(encoding="utf-8"))
            assert [p.name for p in (root / "promotion/dist").iterdir()] == ["index.js"]
            assert receipt == {"target": target, "source": source, "run": "123", "archive": digest,
                               "sha256": hashlib.sha256(expected).hexdigest()}

run("gp-tenant-site-staging", [stage, ordinary], stage["digest"][7:])
run("gp-tenant-site-staging", [ordinary], ordinary["digest"][7:], manual=True)
run("gp-tenant-site", [stage, ordinary], ordinary["digest"][7:])
run("gp-tenant-site", [stage, ordinary, proof], ordinary["digest"][7:], module_bytes)
run("gp-tenant-site", [stage, ordinary, proof, proof], ordinary["digest"][7:])
run("gp-tenant-site", [stage, ordinary, wrong], ordinary["digest"][7:])
run("gp-tenant-site", [stage], stage["digest"][7:])
run("gp-tenant-site-staging", [stage, ordinary], ordinary["digest"][7:], manual=True)
run("gp-tenant-site-staging", [stage, stage, ordinary], stage["digest"][7:], manual=True)
run("gp-tenant-site-staging", [stage, ordinary], stage["digest"][7:], b"synthetic stage module", manual=True)
run("gp-tenant-site-staging", [stage], stage["digest"][7:], manual=True, owner=False)
run("gp-tenant-site-staging", [stage], stage["digest"][7:], manual=True, workflow="greenput")
run("gp-tenant-site-staging", [stage], stage["digest"][7:], manual=True, build_patch={"actor": {"id": 99}})
run("gp-tenant-site-staging", [stage], stage["digest"][7:], manual=True, build_patch={"run_attempt": 2})
run("gp-tenant-site-staging", [stage], stage["digest"][7:], manual=True, build_patch={"event": "workflow_dispatch"})
for invalid in [{"GITHUB_SHA": "b" * 40}, {"GITHUB_RUN_ATTEMPT": "2"}, {"PREVIOUS": ""}]:
    run("gp-tenant-site-staging", [stage], stage["digest"][7:], manual=True, env_patch=invalid)
run("gp-tenant-site-staging", [{**stage, "expired": True}], stage["digest"][7:], manual=True)
run("gp-tenant-site-staging", [{**stage, "workflow_run": {**provenance, "id": 124}}],
    stage["digest"][7:], manual=True)

marketing_module = b"synthetic marketing module"
marketing_bytes = blob("index.js", marketing_module)
marketing = {**entry("marketing-worker-bundle", 5, marketing_bytes), "workflow_run": provenance}
marketing_options = {"manual": True, "downloads": {"artifacts/5/zip": marketing_bytes}}
run("greenput-marketing", [marketing, ordinary], marketing["digest"][7:], marketing_module, **marketing_options)
run("greenput-marketing", [marketing], marketing["digest"][7:])
run("greenput-marketing", [marketing], marketing["digest"][7:], owner=False, **marketing_options)
run("greenput-marketing", [marketing], marketing["digest"][7:], env_patch={"PREVIOUS": "inspect"}, **marketing_options)
run("greenput-marketing", [marketing], marketing["digest"][7:], workflow="ci", **marketing_options)
run("greenput-marketing", [marketing], "b" * 64, **marketing_options)
run("greenput-marketing", [marketing, marketing], marketing["digest"][7:], **marketing_options)
run("greenput-api", [marketing], marketing["digest"][7:], workflow="greenput", **marketing_options)
run("greenput-marketing", [{**marketing, "workflow_run": {**provenance, "head_sha": "b" * 40}}],
    marketing["digest"][7:], **marketing_options)
extra = io.BytesIO()
with zipfile.ZipFile(extra, "w") as bundle:
    bundle.writestr("index.js", marketing_module)
    bundle.writestr("assets/unexpected.webp", b"not an expected bundle member")
wrong_marketing = {**entry("marketing-worker-bundle", 6, extra.getvalue()), "workflow_run": provenance}
run("greenput-marketing", [wrong_marketing], wrong_marketing["digest"][7:], manual=True,
    downloads={"artifacts/6/zip": extra.getvalue()})
wrong_stage = {**entry("public-stage-" + source, 7, extra.getvalue()), "workflow_run": provenance}
run("gp-tenant-site-staging", [wrong_stage], wrong_stage["digest"][7:], manual=True,
    downloads={"artifacts/7/zip": extra.getvalue()})

def worker_bundle(label, files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bundle:
        for name, content in files:
            bundle.writestr(name, content)
    data = buffer.getvalue()
    return {**entry(label, 8, data), "workflow_run": provenance}, {"artifacts/8/zip": data}

worker, worker_downloads = worker_bundle("worker-bundle", [("index.js", b"greenput API")])
advanced_main = {"GITHUB_SHA": "b" * 40}
run("greenput-api", [worker], worker["digest"][7:], b"greenput API", downloads=worker_downloads)
run("greenput-api", [worker], worker["digest"][7:], b"greenput API", downloads=worker_downloads,
    env_patch=advanced_main, main_proof=True, require_proof=True)
for proof_result in (False, None, "timeout"):
    run("greenput-api", [worker], worker["digest"][7:], downloads=worker_downloads,
        env_patch=advanced_main, main_proof=proof_result, require_proof=True)
run("greenput-api", [worker], "0" * 64, downloads=worker_downloads,
    env_patch=advanced_main, main_proof=True, require_proof=True)
run("greenput-api", [worker], worker["digest"][7:], env_patch={"GITHUB_SHA": "invalid"})
for event_mismatch in ({"head_sha": "c" * 40}, {"actor": {"id": 99}}, {"run_attempt": 2},
                       {"event": "pull_request"}, {"head_branch": "feature"}, {"id": 124}):
    run("greenput-api", [worker], worker["digest"][7:], env_patch=advanced_main,
        event_patch=event_mismatch, main_proof=True)
run("greenput-api", [worker], worker["digest"][7:], env_patch=advanced_main, main_proof=True,
    require_proof=True, build_patch={"actor": {"id": 99}})
run("greenput-api", [worker], worker["digest"][7:], env_patch=advanced_main, main_proof=True,
    require_proof=True, workflow="ci")

platform, platform_downloads = worker_bundle("platform-dist", [
    ("index.html", b"greenput app html"), ("index.js", b"greenput app JS")])
run("greenput-app", [platform], platform["digest"][7:], b"greenput app JS", downloads=platform_downloads,
    env_patch=advanced_main, main_proof=True, require_proof=True)

tenant_files = [("index.js", b"demo and wildcard"), ("index.js.map", b"map"), ("README.md", b"readme")]
tenant, tenant_downloads = worker_bundle("tenant-worker-bundle", tenant_files)
pin = tenant["digest"][7:]
# The current control checkout can include a newer promoter. The JS verifier
# checks ancestry and unchanged product inputs before any Worker activation.
run("greenput-tenant", [ordinary, marketing, tenant], pin, b"demo and wildcard", manual=True,
    downloads=tenant_downloads, env_patch={"GITHUB_SHA": "b" * 40})
run("greenput-tenant", [tenant], pin, b"demo and wildcard", manual=True,
    downloads=tenant_downloads, env_patch={"PREVIOUS": "inspect"})
run("greenput-tenant", [tenant], pin, downloads=tenant_downloads)
run("greenput-tenant", [tenant], pin, downloads=tenant_downloads, env_patch={"PREVIOUS": "inspect"})
run("greenput-tenant", [marketing], marketing["digest"][7:], **marketing_options)
for options in ({"owner": False}, {"workflow": "ci"}, {"build_patch": {"actor": {"id": 99}}},
                {"build_patch": {"run_attempt": 2}}, {"build_patch": {"event": "workflow_dispatch"}},
                {"build_patch": {"conclusion": "failure"}}, {"build_patch": {"head_branch": "other"}}):
    run("greenput-tenant", [tenant], pin, manual=True, downloads=tenant_downloads, **options)
for patch in ({"GITHUB_SHA": ""}, {"GITHUB_RUN_ATTEMPT": "2"}, {"PREVIOUS": "bad"}, {"PREVIOUS": "Inspect"},
              {"TREE": "other"}, {"SHARED": "other"}):
    run("greenput-tenant", [tenant], pin, manual=True, downloads=tenant_downloads, env_patch=patch)
for candidates in ([tenant, tenant], [{**tenant, "expired": True}], [marketing], [ordinary],
                   [{**tenant, "workflow_run": {**provenance, "head_sha": "b" * 40}}]):
    run("greenput-tenant", candidates, pin, manual=True, downloads=tenant_downloads)
run("greenput-tenant", [tenant], "0" * 64, manual=True, downloads=tenant_downloads)
for invalid in (tenant_files[1:], [("index.js", b"")], tenant_files + [("extra.js", b"extra")],
                tenant_files + [("../index.js", b"extra")]):
    item, content = worker_bundle("tenant-worker-bundle", invalid)
    run("greenput-tenant", [item], item["digest"][7:], manual=True, downloads=content)

files = [("tenant-site-worker/index.js", b"unrelated"), ("leads/index.js", b"leads"),
         ("leads/index.js.map", b"map"), ("leads/README.md", b"readme")]
leads, downloads = worker_bundle("dist-" + source, files)
digest = leads["digest"][7:]
run("dl-leads", [leads], digest, b"leads", manual=True, downloads=downloads)
run("dl-leads", [leads], digest, downloads=downloads)
for options in ({"owner": False}, {"workflow": "greenput"}, {"build_patch": {"actor": {"id": 99}}},
                {"build_patch": {"run_attempt": 2}}, {"build_patch": {"event": "workflow_dispatch"}},
                {"build_patch": {"conclusion": "failure"}}):
    run("dl-leads", [leads], digest, manual=True, downloads=downloads, **options)
for patch in ({"GITHUB_SHA": "b"*40}, {"GITHUB_RUN_ATTEMPT": "2"}, {"PREVIOUS": "bad"}, {"PREVIOUS": "inspect"},
              {"TREE": "other"}):
    run("dl-leads", [leads], digest, manual=True, downloads=downloads, env_patch=patch)
for candidates in ([leads, leads], [{**leads, "expired": True}], [stage],
                   [{**leads, "workflow_run": {**provenance, "id": 124}}]):
    run("dl-leads", candidates, digest, manual=True, downloads=downloads)
run("dl-leads", [leads], "0"*64, manual=True, downloads=downloads)
for invalid in (files[:1], [("leads/index.js", b"")], files + [("leads/extra.js", b"other")],
                files + [("leads/../index.js", b"extra")]):
    item, content = worker_bundle("dist-" + source, invalid)
    run("dl-leads", [item], item["digest"][7:], manual=True, downloads=content)

receipt_name = "production-schema-receipt.json"
receipt_zip = blob(receipt_name, '{"ok":true}')
link = zipfile.ZipInfo(receipt_name)
link.external_attr = 0o120777 << 16
large = io.BytesIO()
with zipfile.ZipFile(large, "w", zipfile.ZIP_DEFLATED) as bundle:
    bundle.writestr(receipt_name, "{}" + " " * 65536)

def check_receipt(data, ident="123", digest=None, valid=False):
    def offline(path, binary=False):
        assert path == "artifacts/123/zip" and binary
        return data
    module.api = offline
    try:
        result = module.pool_receipt(ident, digest or "sha256:" + hashlib.sha256(data).hexdigest())
    except ValueError:
        assert not valid
    else:
        assert valid and json.loads(result) == {"ok": True}

check_receipt(receipt_zip, valid=True)
check_receipt(receipt_zip, ident="0")
check_receipt(receipt_zip, ident="123/other")
check_receipt(receipt_zip, digest="sha256:" + "0"*64)
check_receipt(receipt_zip, digest=hashlib.sha256(receipt_zip).hexdigest())
check_receipt(worker_bundle("receipt", [(receipt_name, "{}"), ("extra", "{}")])[1]["artifacts/8/zip"])
check_receipt(blob("nested/" + receipt_name, "{}"))
check_receipt(blob(link, "{}"))
check_receipt(blob(receipt_name, "{}" + " " * 65536))
check_receipt(large.getvalue())
for malformed in ("[]", "{", '{"ok":true,"ok":false}', '{"n":NaN}'):
    check_receipt(blob(receipt_name, malformed))
