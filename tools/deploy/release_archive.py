"""Fetch one successful main build into a fresh directory outside the checkout."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import zipfile

REPO = "DuganLabs/public"


def require(ok, why):
    if not ok:
        raise ValueError(why)


def api(path, binary=False):
    data = subprocess.check_output(
        ["gh", "api", "--hostname", "github.com", f"repos/{REPO}/actions/{path}"],
        timeout=90, stderr=subprocess.DEVNULL,
    )
    return data if binary else json.loads(data)


def pool_receipt(artifact_id, digest):
    require(re.fullmatch(r"[1-9][0-9]{0,18}", artifact_id)
            and re.fullmatch(r"sha256:[0-9a-f]{64}", digest), "Invalid receipt pins")
    data = api(f"artifacts/{artifact_id}/zip", True)
    require(0 < len(data) <= 65536 and "sha256:" + hashlib.sha256(data).hexdigest() == digest,
            "Invalid receipt archive")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = archive.infolist()
        require(len(members) == 1, "Expected one receipt")
        item = members[0]
        require(item.filename == item.orig_filename == "production-schema-receipt.json"
                and stat.S_IFMT(item.external_attr >> 16) in (0, stat.S_IFREG)
                and not item.external_attr & 0x10 and not item.flag_bits & 1
                and item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                and 0 < item.file_size <= 65536, "Invalid receipt member")
        raw = archive.read(item)

    def unique(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), "Duplicate receipt key")
        return result

    receipt = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    require(isinstance(receipt, dict), "Expected receipt object")
    return json.dumps(receipt, allow_nan=False, separators=(",", ":"))


def extract(archive, dest, prefix="", single=None):
    dest.mkdir()
    seen = set()
    with zipfile.ZipFile(archive) as z:
        require(sum(i.file_size for i in z.infolist()) <= 256 * 1024**2, "Archive too large")
        for item in z.infolist():
            name = item.filename
            if not name.startswith(prefix):
                continue
            member = name[len(prefix):]
            if not member or (single and member != single):
                continue
            parts = member.removesuffix("/").split("/")
            require(all(re.fullmatch(r"[a-zA-Z0-9_@+~-][a-zA-Z0-9_@+.~-]*", p) for p in parts)
                    and name == item.orig_filename and member.casefold() not in seen
                    and stat.S_IFMT(item.external_attr >> 16) in (0, stat.S_IFDIR if item.is_dir() else stat.S_IFREG)
                    and parts[0].lower() not in ("functions", "wrangler.toml", "wrangler.json", "wrangler.jsonc"),
                    "Unexpected archive member")
            seen.add(member.casefold())
            if not item.is_dir():
                out = dest.joinpath(*parts)
                out.parent.mkdir(parents=True, exist_ok=True)
                with out.open("xb") as f:
                    f.write(z.read(item))
    if single:
        require((dest / single).is_file(), "Missing selected file")



def verify_tenant_receipt(receipt, module, source, run, attempt):
    proof = json.loads(Path(receipt).read_text(encoding="utf-8"))
    worker = Path(module).read_bytes()
    expected = {
        "schemaVersion": 1, "scope": "tenant-production-offline",
        "source": source, "run": run, "attempt": attempt,
        "sha256": hashlib.sha256(worker).hexdigest(), "uncompressedBytes": len(worker),
        "publicHosts": 32, "routeChecks": 64, "privateRoutePatterns": 13,
        "total": 66, "screenshots": 132,
    }
    require(len(worker) > 0 and type(proof) is dict and proof == expected
            and all(type(proof[k]) is type(v) for k, v in expected.items()),
            "Missing or mismatched tenant production proof")
    print("Verified tenant production proof", source, expected["sha256"])

def verify_main_advance(target, source, control):
    require(all(re.fullmatch(r"[0-9a-f]{40}", revision) for revision in (source, control)),
            "Invalid automatic control source")
    if source == control:
        return
    # Reuse the promotion gate's ancestry and target-input proof. The helper
    # runs from the trusted control checkout, never from the build archive.
    verifier = Path(__file__).resolve().with_name("auto-release.mjs")
    try:
        subprocess.run(
            ["node", str(verifier), "verify-main", target, source, control],
            cwd=verifier.parents[2], check=True, timeout=30,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("Missing automatic main-advance proof") from exc


def prepare(env):
    target, source, run, digest = (env[k] for k in ("TARGET", "SOURCE", "RUN_ID", "ARCHIVE"))
    require(env["GITHUB_REF"] == "refs/heads/main" and env["GITHUB_REPOSITORY"] == REPO,
            "Expected trusted main release")
    automatic = env["GITHUB_EVENT_NAME"] == "workflow_run"
    public_stage = target == "gp-tenant-site-staging"
    leads = target == "dl-leads"
    tenant = target == "greenput-tenant"
    owner_build = public_stage or leads or tenant
    owner_dispatch = owner_build or target == "greenput-marketing"
    previous = env.get("PREVIOUS", "")
    require(previous != "inspect" or tenant, "Inspection is limited to the wildcard Worker")
    if automatic:
        require(not owner_dispatch, "Selected Worker requires manual approval")
        event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
        event_run = event["workflow_run"]
        require(event["action"] == "completed" and event_run["id"] == int(run)
                and event_run["head_sha"] == source
                and event_run["event"] == "push" and event_run["head_branch"] == "main"
                and event_run["head_repository"]["full_name"] == REPO
                and event["repository"]["full_name"] == REPO and event_run["actor"]["id"] == 23459839
                and event_run["run_attempt"] == 1 and event_run["status"] == "completed"
                and event_run["conclusion"] == "success"
                and target in ("gp-tenant-site", "greenput-api", "greenput-app"),
                "Unexpected automatic release event")
        verify_main_advance(target, source, env.get("GITHUB_SHA", ""))
    else:
        require(env["GITHUB_EVENT_NAME"] == "workflow_dispatch", "Expected manual main dispatch")
        if owner_dispatch:
            require(env.get("GITHUB_ACTOR_ID") == "23459839", "Expected owner dispatch")
        if owner_build:
            # A newer control checkout may promote the wildcard Worker only
            # after the promoter verifies ancestry and unchanged build inputs.
            control = env.get("GITHUB_SHA", "")
            require(re.fullmatch("[a-f0-9]{40}", control) and (tenant or source == control)
                    and env.get("GITHUB_RUN_ATTEMPT") == "1", "Expected main control and first-attempt dispatch")
            require(previous == "inspect" or re.fullmatch("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", previous),
                    "Missing Worker rollback pin")
        if leads or tenant:
            require(not env.get("TREE") and not env.get("SHARED"), "Unexpected co-selected input")
    require(re.fullmatch("[a-f0-9]{40}", source) and re.fullmatch("[1-9][0-9]*", run)
            and re.fullmatch("[a-f0-9]{64}", digest), "Invalid build identity")
    name = {"t4bs": "dist-" + source, "gp-tenant-site": "dist-" + source, "dl-leads": "dist-" + source,
            "gp-tenant-site-staging": "public-stage-" + source, "greenput-app": "platform-dist",
            "greenput-api": "worker-bundle", "greenput-marketing": "marketing-worker-bundle",
            "greenput-tenant": "tenant-worker-bundle"}[target]
    workflow = "ci" if target in ("t4bs", "gp-tenant-site", "gp-tenant-site-staging", "dl-leads") else "greenput"
    path = "runs/" + run
    record = api(path)
    require(record["id"] == int(run) and record["run_attempt"] == 1
            and record["event"] == "push" and record["head_branch"] == "main"
            and record["head_sha"] == source and record["conclusion"] == "success"
            and record["status"] == "completed" and record["head_repository"]["full_name"] == REPO
            and record["path"] == f".github/workflows/{workflow}.yml", "Expected successful main build")
    if automatic or owner_build or env.get("SITE_SCHEMA_RUN"):
        require((record.get("actor") or {}).get("id") == 23459839,
                "Expected owner Worker build")
    pool = api(path + "/artifacts?per_page=100")
    require(len(pool["artifacts"]) == pool["total_count"], "Incomplete artifact list")
    root = Path(env["RUNNER_TEMP"]) / "promotion"
    root.mkdir()
    def download(label, filename, pin=None):
        matches = [a for a in pool["artifacts"] if a["name"] == label]
        require(len(matches) == 1 and not matches[0]["expired"], "Missing or ambiguous artifact")
        a = matches[0]
        require(0 < a["size_in_bytes"] < 100 * 1024**2, "Invalid artifact size")
        if owner_dispatch:
            build = a.get("workflow_run") or {}
            require(build.get("id") == int(run) and build.get("head_sha") == source
                    and build.get("head_branch") == "main", "Selected Worker artifact source mismatch")
        data = api(f"artifacts/{int(a['id'])}/zip", True)
        sha = hashlib.sha256(data).hexdigest()
        require((pin is None or pin == sha) and a["digest"] == "sha256:" + sha, "Archive digest mismatch")
        (root / filename).write_bytes(data)
        print(label, a["id"], sha)

    download(name, "build.zip", digest)
    if target == "t4bs":
        download("t4bs-review-" + source + "-1", "review.zip")
        extract(root / "review.zip", root / "receipt", single="review.json")
        extract(root / "build.zip", root / "t4bs-game", "t4bs-game/")
        # Reconcile a co-selected Worker against its already deployed module.
        plan = json.loads((root / "receipt/review.json").read_text())["plan"]
        if plan["scope"] == "reconcile":
            extract(root / "build.zip", root / "shared", "tenant-site-worker/", "index.js")
    elif target == "gp-tenant-site":
        download("tenant-product-review-" + source + "-1", "product-review.zip")
        extract(root / "product-review.zip", root / "product-receipt", single="receipt.json")
        extract(root / "build.zip", root / "candidate", "tenant-site-worker/", "index.js")
        verify_tenant_receipt(root / "product-receipt/receipt.json", root / "candidate/index.js", source, run, "1")
        (root / "candidate").rename(root / "dist")
    elif target == "greenput-app":
        extract(root / "build.zip", root / "dist")
        require((root / "dist/index.html").is_file() and not (root / "dist/_worker.js").exists(),
                "Expected a static Pages build")
    elif public_stage:
        with zipfile.ZipFile(root / "build.zip") as bundle:
            require(bundle.namelist() == ["index.js"], "Expected one public staging module")
        extract(root / "build.zip", root / "dist", single="index.js")
        require((root / "dist/index.js").stat().st_size > 0, "Missing public staging module")
    elif leads or tenant or target == "greenput-marketing":
        # The root dist archive can contain unrelated projects. Never extract
        # another project's module or any auxiliary files alongside this one.
        prefix = "leads/" if leads else ""
        with zipfile.ZipFile(root / "build.zip") as bundle:
            members = [n[len(prefix):] for n in bundle.namelist() if n.startswith(prefix)]
            require(members.count("index.js") == 1
                    and len(members) == len(set(members))
                    and set(members) <= {"index.js", "index.js.map", "README.md"},
                    "Expected one code-only Worker module")
        extract(root / "build.zip", root / "candidate", prefix, single="index.js")
        module = (root / "candidate/index.js").read_bytes()
        require(len(module) > 0, "Missing Worker module")
        receipt = {"dl-leads": "leads-module.json", "greenput-marketing": "marketing-module.json",
                   "greenput-tenant": "tenant-module.json"}[target]
        (root / receipt).write_text(json.dumps({
            "target": target, "source": source, "run": run, "archive": digest,
            "sha256": hashlib.sha256(module).hexdigest(),
        }), encoding="utf-8")
        (root / "candidate").rename(root / "dist")
    else:
        extract(root / "build.zip", root / "dist", "tenant-site-worker/" if workflow == "ci" else "", "index.js")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--pool-receipt":
        print(pool_receipt(sys.argv[2], sys.argv[3]))
    elif len(sys.argv) == 4 and sys.argv[1] == "--check-tenant-receipt":
        verify_tenant_receipt(sys.argv[2], sys.argv[3], os.environ["GITHUB_SHA"], os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"])
    else:
        require(len(sys.argv) == 1, "Unexpected archive arguments")
        prepare(os.environ)
