"""Offline staged-pair checks. No subprocesses or network."""
from contextlib import chdir, redirect_stdout
from hashlib import sha256
from io import BytesIO, StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import stage_pair as pair


def zip_bytes(files):
    buf = BytesIO()
    with ZipFile(buf, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buf.getvalue()


class StagePairTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(chdir(self.enterContext(TemporaryDirectory())))
        self.enterContext(redirect_stdout(StringIO()))  # Never print synthetic verification as a real receipt.
        self.api = self.enterContext(patch.object(pair, "api", side_effect=self.request))
        self.worker = b"fixture"
        sha = sha256(self.worker).hexdigest()
        self.enterContext(patch.object(pair, "MODULE", sha))
        self.replies = {}
        self.game = "a" * 40
        self.env = dict(GITHUB_ACTIONS="true", GITHUB_REF="refs/heads/main", GITHUB_REPOSITORY=pair.REPO,
                        GAME_SOURCE=self.game, GAME_RUN="123")
        source, run = pair.TENANT[:2]
        self.receipt = dict(schemaVersion=1, scope="tenant-production-offline", source=source, run=run, attempt="1",
                            sha256=sha, uncompressedBytes=len(self.worker), publicHosts=32, routeChecks=64,
                            privateRoutePatterns=13, total=66, screenshots=132)
        tenant = self.add(run, source, 1, "dist-" + source, {"tenant-site-worker/index.js": self.worker,
                                                              "unrelated/index.html": b"skip"})
        self.enterContext(patch.object(pair, "TENANT", (source, run, tenant)))
        self.add(run, source, 2, "tenant-product-review-" + source + "-1", {"receipt.json": json.dumps(self.receipt)})
        files = {name: name.encode() for name in ["_headers", "_routes.json", "_worker.js/index.js",
                                                 "asset-manifest.json", "index.html"]}
        hashes = {"/" + name: sha256(data).hexdigest() for name, data in files.items()}
        self.env["GAME_TREE"] = sha256(json.dumps(hashes, separators=(",", ":")).encode()).hexdigest()
        self.env["GAME_ARCHIVE"] = self.add("123", self.game, 3, "dist-" + self.game,
                                            {"t4bs-game/" + k: v for k, v in reversed(files.items())})
        self.review = dict(commit=self.game, run="123-1", archive=self.env["GAME_ARCHIVE"],
                           plan=dict(scope="reconcile", staging_apps=["dl-leads"], production_apps=["dl-leads", "t4bs-game"]),
                           report=dict(status="passed", digests=hashes, tree=self.env["GAME_TREE"],
                                       counts={"operator-browser.mjs": 54, "session-browser.mjs": 7}))

    def add(self, run, source, ident, name, files):
        path = "runs/" + run
        self.replies[path] = dict(id=int(run), run_attempt=1, status="completed", conclusion="success",
                                  head_branch="main", head_sha=source, head_repository=dict(full_name=pair.REPO),
                                  event="push", path=".github/workflows/ci.yml")
        pool = self.replies.setdefault(path + "/artifacts?per_page=100", dict(total_count=0, artifacts=[]))
        data = self.replies[f"artifacts/{ident}/zip"] = zip_bytes(files)
        digest = sha256(data).hexdigest()
        pool["artifacts"].append(dict(id=ident, name=name, expired=False, size_in_bytes=len(data), digest="sha256:" + digest))
        pool["total_count"] += 1
        return digest

    def request(self, path, binary=False):
        self.assertEqual(binary, path.endswith("/zip"))
        return self.replies[path]

    def attach(self):
        self.add("123", self.game, 4, "t4bs-review-" + self.game + "-1", {"review.json": json.dumps(self.review, indent=2)})

    def test_game_review_requires_isolated_push_and_exact_receipts(self):
        game = Path("dist/apps/t4bs-game")
        game.mkdir(parents=True)
        worker = game.parent / "tenant-site-worker"
        env = dict(self.env, GITHUB_ACTOR_ID="23459839", GITHUB_RUN_ATTEMPT="1",
                   GITHUB_EVENT_NAME="push", REVIEW_APPS='["t4bs-game"]')
        pins = dict(zip(("source", "run", "archive"), pair.TENANT), sha256=pair.MODULE)
        for field, value in [("GITHUB_ACTOR_ID", "0"), ("GITHUB_RUN_ATTEMPT", "2"),
                             ("GITHUB_EVENT_NAME", "pull_request"), ("GITHUB_REF", "refs/heads/other"),
                             ("REVIEW_APPS", '["tenant-site-worker","t4bs-game"]')]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                pair.review_worker({**env, field: value}, pins)
        self.api.assert_not_called()
        for field in ("archive", "sha256"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                pair.review_worker(env, {**pins, field: "0" * 64})
            self.assertFalse(worker.exists())
        with patch.dict(self.replies, {"artifacts/2/zip": b"drift"}), self.assertRaises(ValueError):
            pair.review_worker(env, pins)
        self.assertFalse(worker.exists())
        self.api.reset_mock()
        pair.review_worker(env, pins)
        self.assertEqual((worker / "index.js").read_bytes(), self.worker)
        self.assertEqual(set(game.parent.iterdir()), {game, worker})
        with self.assertRaises(ValueError):
            pair.review_worker(env, pins)
        self.assertEqual(self.api.call_count, 4)

    def test_preserves_review_and_reads_once(self):
        self.review["report"]["tenant"] = "b" * 64
        self.attach()
        pair.stage_pair(self.env)
        self.assertEqual(Path("dist/apps/tenant-site-worker/index.js").read_bytes(), self.worker)
        self.assertEqual(Path("dist/audit/stage-pair/review.json").read_bytes(), json.dumps(self.review, indent=2).encode())
        self.assertFalse(Path("dist/apps/unrelated").exists())
        self.assertEqual(len(self.api.call_args_list), 8)
        self.assertEqual(len({call.args[0] for call in self.api.call_args_list}), 8)
        with self.assertRaisesRegex(ValueError, "fresh checkout"):
            pair.stage_pair(self.env)
        self.assertEqual(len(self.api.call_args_list), 8)

    def test_no_earlier_pair_required(self):
        self.review["plan"] = dict(scope="game-only", staging_apps=[], production_apps=["t4bs-game"])
        self.attach()
        pair.stage_pair(self.env)
        self.assertTrue(Path("dist/apps/t4bs-game/_worker.js/index.js").is_file())

    def test_rejects_drift_and_no_partial_output(self):
        self.attach()
        for obj, key, bad in [
            (self.env, "GAME_TREE", "e" * 64), (self.env, "GAME_ARCHIVE", "f" * 64),
            (self.env, "GITHUB_REF", "refs/heads/topic"), (self.replies["runs/123"], "run_attempt", 2),
            (self.replies["runs/123"], "head_sha", "0" * 40), (self.replies["runs/" + pair.TENANT[1]], "conclusion", "failure"),
            (self.replies, "artifacts/1/zip", b"changed"), (self.replies, "artifacts/4/zip", b"changed"),
        ]:
            with self.subTest(key=key), patch.dict(obj, {key: bad}), self.assertRaises(ValueError):
                pair.stage_pair(self.env)
            self.assertFalse(Path("dist").exists())

    def test_rejects_review_drift(self):
        report = self.review["report"]
        for obj, key, value in [
            (self.review, "run", "123-2"), (self.review, "archive", "a" * 64), (self.review, "commit", "b" * 40),
            (report, "status", "failed"), (report, "tree", "a" * 64), (report, "digests", {}),
            (report["counts"], "operator-browser.mjs", 53), (report["counts"], "session-browser.mjs", 6),
        ]:
            with self.subTest(key=key), patch.dict(obj, {key: value}), self.assertRaises(ValueError):
                self.replies["runs/123/artifacts?per_page=100"]["artifacts"][1:] = []
                self.replies["runs/123/artifacts?per_page=100"]["total_count"] = 1
                self.attach()
                pair.stage_pair(self.env)
            self.assertFalse(Path("dist").exists())


if __name__ == "__main__":
    unittest.main()
