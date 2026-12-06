"""Unit tests for scripts/deploy/deploy-release.py."""

import gzip
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock


SCRIPT_PATH = Path(__file__).resolve().parents[1] / "deploy" / "deploy-release.py"
SPEC = importlib.util.spec_from_file_location("deploy_release", SCRIPT_PATH)
assert SPEC is not None and SPEC.loader is not None
mod = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mod)


def _git(cwd: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", *args],
        cwd=cwd,
        text=True,
        capture_output=True,
        check=True,
    )
    return result.stdout.strip()


def _init_source_repo(root: Path) -> str:
    _git(root, "init", "-b", "main")
    _git(root, "config", "user.name", "CI Test")
    _git(root, "config", "user.email", "ci@example.invalid")
    (root / "deploy/compose").mkdir(parents=True)
    (root / "deploy/nginx").mkdir(parents=True)
    (root / "docker-compose.yml").write_text("services: {}\n", encoding="utf-8")
    (root / "deploy/compose/docker-compose.ci.yml").write_text("services: {}\n", encoding="utf-8")
    (root / "deploy/nginx/default.conf").write_text("server {}\n", encoding="utf-8")
    _git(root, "add", ".")
    _git(root, "commit", "-m", "init")
    return _git(root, "rev-parse", "HEAD")


def _commit_update(root: Path, message: str, marker: str) -> str:
    (root / "deploy/nginx/default.conf").write_text(f"# {marker}\nserver {{}}\n", encoding="utf-8")
    _git(root, "add", ".")
    _git(root, "commit", "-m", message)
    return _git(root, "rev-parse", "HEAD")


API_DIGEST_1 = "ghcr.io/vod-studio/litegrid-api@sha256:" + "1" * 64
WEB_DIGEST_1 = "ghcr.io/vod-studio/litegrid-web@sha256:" + "2" * 64
API_DIGEST_2 = "ghcr.io/vod-studio/litegrid-api@sha256:" + "3" * 64
WEB_DIGEST_2 = "ghcr.io/vod-studio/litegrid-web@sha256:" + "4" * 64


class FakeDeployment(mod.Deployment):
    """In-memory harness replacing container CLI calls and HTTP probes."""

    def __init__(self, args, *, live_api="sha256:aaa", live_web="sha256:bbb"):
        with mock.patch.object(mod, "detect_runtime", return_value=(["docker"], ["docker", "compose"])):
            super().__init__(args)
        self.image_ids = {
            "sha256:aaa": "sha256:aaa",
            "sha256:bbb": "sha256:bbb",
            API_DIGEST_1: "sha256:api1",
            WEB_DIGEST_1: "sha256:web1",
            API_DIGEST_2: "sha256:api2",
            WEB_DIGEST_2: "sha256:web2",
        }
        self.live = {"api": live_api, "web": live_web}
        self.pulled: list[str] = []
        self.compose_calls: list[tuple[str, ...]] = []
        self.nginx_reloaded = 0
        self.fail_migrate = False
        self.fail_verify_images: set[str] = set()
        self.migrations = ["0001_initial_schema.up.sql"]

    def inspect_image(self, name: str) -> str:
        if name not in self.image_ids:
            raise mod.DeployError(f"Unknown image: {name}")
        return self.image_ids[name]

    def pull_image(self, name: str) -> None:
        self.pulled.append(name)

    def actual_image(self, component: str, *, require_running: bool = True) -> str:
        return self.live[component]

    def schema_versions(self) -> list[str]:
        return list(self.migrations)

    def backup_database(self, label: str) -> Path:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        path = self.backups_dir / f"litegrid-20261206-000000-{label}.sql.gz"
        with gzip.open(path, "wb") as stream:
            stream.write(b"-- fake dump\n")
        self._rotate_backups()
        return path

    def compose(self, manifest: dict, *arguments: str, config_root=None, timeout: int = 600):
        self.compose_calls.append(arguments)
        if arguments[0] == "run" and "/app/litegrid-migrate" in arguments:
            if self.fail_migrate:
                raise mod.DeployError("migration error")
            self.migrations = ["0001_initial_schema.up.sql", "0002_self_report_mode.up.sql"]
        elif arguments[0] == "up":
            target = arguments[-1]
            self.live[target] = self.image_ids[manifest[f"{target}_image"]]
        return subprocess.CompletedProcess(arguments, 0, "", "")

    def reload_nginx_proxy(self) -> None:
        self.nginx_reloaded += 1

    def fetch_direct(self, url: str) -> tuple[bytes, str]:
        if self.live["api"] in self.fail_verify_images or self.live["web"] in self.fail_verify_images:
            raise mod.DeployError("simulated unhealthy endpoint")
        if url.endswith("/api/health"):
            return b'{"status":"ok"}', "application/json"
        if url.endswith("/"):
            html = (
                "<!doctype html><html><head><title>litegrid</title>"
                '<link rel="stylesheet" href="/assets/app.css">'
                "</head><body>"
                '<script type="module" src="/assets/app.js"></script>'
                "</body></html>"
            )
            return html.encode("utf-8"), "text/html; charset=utf-8"
        if url.endswith(".js"):
            return b"console.log(1);", "application/javascript"
        if url.endswith(".css"):
            return b"body{}", "text/css"
        raise mod.DeployError(f"unexpected URL {url}")


class DeployReleaseTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.source = root / "source"
        self.deploy = root / "deploy"
        self.source.mkdir()
        (self.deploy / "deploy/nginx").mkdir(parents=True)
        (self.deploy / ".env").write_text("POSTGRES_PASSWORD=secret\n", encoding="utf-8")
        (self.deploy / "docker-compose.yml").write_text("services: {}\n", encoding="utf-8")
        (self.deploy / "deploy/nginx/default.conf").write_text("# bootstrap\nserver {}\n", encoding="utf-8")
        self.sha1 = _init_source_repo(self.source)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _write_manifest(self, name: str, version: str, revision: str, api_img: str, web_img: str) -> Path:
        path = Path(self.tmp.name) / name
        path.write_text(
            json.dumps(
                {
                    "version": version,
                    "revision": revision,
                    "api_image": api_img,
                    "web_image": web_img,
                }
            ),
            encoding="utf-8",
        )
        return path

    def _args(self, *extra: str):
        return mod.parse_args(
            [
                "--deploy-dir",
                str(self.deploy),
                "--source-root",
                str(self.source),
                "--health-attempts",
                "1",
                "--health-interval",
                "0",
                *extra,
            ]
        )

    def test_argument_validation(self) -> None:
        with self.assertRaises(SystemExit):
            mod.parse_args(["--rollback", "v1.0.0", "--resume"])
        with self.assertRaises(SystemExit):
            mod.parse_args(["--rollback", "v1.0.0", "--component", "api"])
        with self.assertRaises(SystemExit):
            mod.parse_args(["--rollback", "../evil"])

    def test_bootstrap_and_forward_deploy(self) -> None:
        manifest = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        dep = FakeDeployment(self._args("--manifest", str(manifest)))
        dep.execute()

        self.assertEqual(dep.pulled, [API_DIGEST_1, WEB_DIGEST_1])
        self.assertEqual(dep.live, {"api": "sha256:api1", "web": "sha256:web1"})
        self.assertEqual(dep.nginx_reloaded, 1)
        self.assertIn(("up", "-d", "--no-build", "--no-deps", "--force-recreate", "web"), dep.compose_calls)

        current = json.loads((self.deploy / ".releases/current.json").read_text(encoding="utf-8"))
        self.assertEqual(current["version"], f"sha-{self.sha1[:7]}")
        prev = (self.deploy / ".releases/previous").read_text(encoding="utf-8").strip()
        self.assertTrue(prev.startswith("bootstrap-"))
        self.assertFalse((self.deploy / ".releases/pending.json").exists())
        self.assertEqual(len(list((self.deploy / ".releases/backups").glob("litegrid-*.sql.gz"))), 1)

    def test_web_only_deploy_skips_migration_and_keeps_api(self) -> None:
        m1 = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        FakeDeployment(self._args("--manifest", str(m1))).execute()

        sha2 = _commit_update(self.source, "web only", "v2")
        m2 = self._write_manifest("m2.json", f"sha-{sha2[:7]}", sha2, API_DIGEST_2, WEB_DIGEST_2)
        dep2 = FakeDeployment(
            self._args("--manifest", str(m2), "--component", "web"),
            live_api="sha256:api1",
            live_web="sha256:web1",
        )
        dep2.execute()

        self.assertFalse(any("/app/litegrid-migrate" in call for call in dep2.compose_calls))
        self.assertEqual(dep2.live, {"api": "sha256:api1", "web": "sha256:web2"})

    def test_auto_rollback_on_verify_failure_does_not_pause(self) -> None:
        m1 = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        FakeDeployment(self._args("--manifest", str(m1))).execute()

        sha2 = _commit_update(self.source, "bad release", "bad")
        m2 = self._write_manifest("m2.json", f"sha-{sha2[:7]}", sha2, API_DIGEST_2, WEB_DIGEST_2)
        dep2 = FakeDeployment(
            self._args("--manifest", str(m2)),
            live_api="sha256:api1",
            live_web="sha256:web1",
        )
        dep2.fail_verify_images.add("sha256:api2")

        with self.assertRaises(mod.DeployError):
            dep2.execute()

        self.assertEqual(dep2.live, {"api": "sha256:api1", "web": "sha256:web1"})
        self.assertFalse((self.deploy / ".releases/pending.json").exists())
        self.assertFalse((self.deploy / ".releases/paused.json").exists())
        self.assertNotIn("# bad", (self.deploy / "deploy/nginx/default.conf").read_text(encoding="utf-8"))

    def test_migration_failure_blocks_switch_and_retains_pending(self) -> None:
        m1 = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        dep = FakeDeployment(self._args("--manifest", str(m1)))
        dep.fail_migrate = True

        with self.assertRaises(mod.DeployError):
            dep.execute()

        self.assertEqual(dep.live, {"api": "sha256:aaa", "web": "sha256:bbb"})
        self.assertTrue((self.deploy / ".releases/pending.json").exists())
        # Subsequent deploy must fail until pending.json is reconciled.
        dep_retry = FakeDeployment(self._args("--manifest", str(m1)))
        with self.assertRaisesRegex(mod.DeployError, "pending.json"):
            dep_retry.execute()

    def test_manual_rollback_previous_pauses_until_resume(self) -> None:
        m1 = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        FakeDeployment(self._args("--manifest", str(m1))).execute()

        sha2 = _commit_update(self.source, "release 2", "v2")
        m2 = self._write_manifest("m2.json", f"sha-{sha2[:7]}", sha2, API_DIGEST_2, WEB_DIGEST_2)
        FakeDeployment(
            self._args("--manifest", str(m2)),
            live_api="sha256:api1",
            live_web="sha256:web1",
        ).execute()

        rb = FakeDeployment(
            self._args("--rollback", "previous", "--reason", "smoke issue"),
            live_api="sha256:api2",
            live_web="sha256:web2",
        )
        rb.execute()
        self.assertEqual(rb.live, {"api": "sha256:api1", "web": "sha256:web1"})
        self.assertTrue((self.deploy / ".releases/paused.json").exists())

        sha3 = _commit_update(self.source, "release 3", "v3")
        m3 = self._write_manifest("m3.json", f"sha-{sha3[:7]}", sha3, API_DIGEST_2, WEB_DIGEST_2)
        blocked = FakeDeployment(
            self._args("--manifest", str(m3)),
            live_api="sha256:api1",
            live_web="sha256:web1",
        )
        with self.assertRaisesRegex(mod.DeployError, "paused"):
            blocked.execute()

        resumed = FakeDeployment(
            self._args("--manifest", str(m3), "--resume"),
            live_api="sha256:api1",
            live_web="sha256:web1",
        )
        resumed.execute()
        self.assertFalse((self.deploy / ".releases/paused.json").exists())
        self.assertEqual(resumed.live, {"api": "sha256:api2", "web": "sha256:web2"})

    def test_superseded_commit_is_skipped(self) -> None:
        sha2 = _commit_update(self.source, "release 2", "v2")
        m2 = self._write_manifest("m2.json", f"sha-{sha2[:7]}", sha2, API_DIGEST_2, WEB_DIGEST_2)
        FakeDeployment(self._args("--manifest", str(m2))).execute()

        _git(self.source, "checkout", "--quiet", self.sha1)
        m1 = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        dep_old = FakeDeployment(
            self._args("--manifest", str(m1)),
            live_api="sha256:api2",
            live_web="sha256:web2",
        )
        dep_old.execute()
        self.assertEqual(dep_old.compose_calls, [])
        self.assertEqual(dep_old.live, {"api": "sha256:api2", "web": "sha256:web2"})

    def test_live_drift_rejected(self) -> None:
        m1 = self._write_manifest("m1.json", f"sha-{self.sha1[:7]}", self.sha1, API_DIGEST_1, WEB_DIGEST_1)
        FakeDeployment(self._args("--manifest", str(m1))).execute()

        sha2 = _commit_update(self.source, "release 2", "v2")
        m2 = self._write_manifest("m2.json", f"sha-{sha2[:7]}", sha2, API_DIGEST_2, WEB_DIGEST_2)
        drifted = FakeDeployment(
            self._args("--manifest", str(m2)),
            live_api="sha256:rogue",
            live_web="sha256:web1",
        )
        with self.assertRaisesRegex(mod.DeployError, "differs from recorded release"):
            drifted.execute()


if __name__ == "__main__":
    unittest.main()
