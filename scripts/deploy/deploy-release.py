#!/usr/bin/env python3
"""Deploy immutable GHCR images for litegrid as one recoverable production transaction."""

import argparse
import contextlib
import fcntl
import gzip
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from urllib.parse import urljoin, urlsplit
from urllib.request import ProxyHandler, Request, build_opener
import uuid


VERSION_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z")
DIGEST_RE = re.compile(r"ghcr\.io/vod-studio/litegrid-(api|web)@sha256:[a-f0-9]{64}\Z")
REVISION_RE = re.compile(r"[a-f0-9]{40}\Z")

CONFIG_FILES = (
    Path("docker-compose.yml"),
    Path("deploy/compose/docker-compose.ci.yml"),
    Path("deploy/nginx/default.conf"),
)


class DeployError(RuntimeError):
    """Domain error raised when a deployment transaction invariant fails."""


def error_summary(error: BaseException) -> str:
    if isinstance(error, subprocess.TimeoutExpired):
        return f"command timed out after {error.timeout}s"
    if isinstance(error, subprocess.CalledProcessError):
        return f"command failed (exit {error.returncode})"
    return str(error)


def atomic_write(path: Path, data: str, mode: int | None = None) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".deploy-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        if mode is not None:
            os.chmod(temporary, mode)
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def write_json(path: Path, value: object) -> None:
    atomic_write(path, json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def normalize_image_id(value: str) -> str:
    return value.strip().removeprefix("sha256:")


def detect_runtime(preferred: str) -> tuple[list[str], list[str]]:
    """Resolve container CLI and compose subcommand for Podman/Docker hosts."""
    if preferred == "docker":
        return ["docker"], ["docker", "compose"]
    if preferred == "podman":
        if shutil.which("podman") and _probe(["podman", "compose", "version"]):
            return ["podman"], ["podman", "compose"]
        if shutil.which("podman-compose"):
            return ["podman"], ["podman-compose"]
        return ["podman"], ["podman", "compose"]

    if shutil.which("docker") and _probe(["docker", "compose", "version"]):
        return ["docker"], ["docker", "compose"]
    if shutil.which("podman") and _probe(["podman", "compose", "version"]):
        return ["podman"], ["podman", "compose"]
    if shutil.which("podman") and shutil.which("podman-compose"):
        return ["podman"], ["podman-compose"]
    raise DeployError("No supported container runtime found (docker compose / podman compose)")


def _probe(command: list[str]) -> bool:
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=10, check=False)
        return result.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


class AssetParser(HTMLParser):
    """Extract same-origin script and stylesheet references from index.html."""

    def __init__(self) -> None:
        super().__init__()
        self.urls: set[str] = set()
        self.has_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        mapping = dict(attrs)
        if tag == "title":
            self.has_title = True
        if tag == "script" and mapping.get("src"):
            self.urls.add(mapping["src"])
        if tag == "link" and mapping.get("rel") in ("stylesheet", "modulepreload"):
            if mapping.get("href"):
                self.urls.add(mapping["href"])


@contextlib.contextmanager
def ignore_termination():
    """Block SIGINT/SIGTERM while restoring the previous healthy release."""
    original = {sig: signal.signal(sig, signal.SIG_IGN) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        yield
    finally:
        for sig, handler in original.items():
            signal.signal(sig, handler)


class Deployment:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.root = args.deploy_dir.resolve()
        self.state = self.root / ".releases"
        self.current_path = self.state / "current.json"
        self.previous_path = self.state / "previous"
        self.pending_path = self.state / "pending.json"
        self.paused_path = self.state / "paused.json"
        self.history_path = self.state / "history.log"
        self.backups_dir = self.state / "backups"
        self.images_file = self.root / ".release-images.json"
        self.container_cmd, self.compose_cmd = detect_runtime(args.runtime)

    def log(self, message: str) -> None:
        print(f"[deploy] {message}", flush=True)

    def run(
        self,
        command: list[str],
        *,
        env: dict[str, str] | None = None,
        check: bool = True,
        cwd: Path | None = None,
        timeout: int = 600,
    ) -> subprocess.CompletedProcess[str]:
        result = subprocess.run(
            command,
            cwd=cwd or self.root,
            env=env,
            text=True,
            capture_output=True,
            timeout=timeout,
            check=False,
        )
        if check and result.returncode:
            # Never print resolved env/secrets from compose stderr/stdout.
            raise DeployError(f"Command failed ({result.returncode}): {' '.join(command[:3])}")
        return result

    def compose(
        self,
        manifest: dict,
        *arguments: str,
        config_root: Path | None = None,
        timeout: int = 600,
    ) -> subprocess.CompletedProcess[str]:
        folder = config_root or self.root
        env = dict(os.environ, API_IMAGE=manifest["api_image"], WEB_IMAGE=manifest["web_image"])
        command = [
            *self.compose_cmd,
            "--project-directory",
            str(self.root),
            "--env-file",
            str(self.root / ".env"),
            "-f",
            str(folder / "docker-compose.yml"),
        ]
        ci_override = folder / "deploy/compose/docker-compose.ci.yml"
        if ci_override.exists():
            command.extend(["-f", str(ci_override)])
        images_override = folder / ".release-images.json"
        if images_override.exists():
            command.extend(["-f", str(images_override)])
        return self.run(command + list(arguments), env=env, timeout=timeout)

    def inspect_image(self, name: str) -> str:
        output = self.run([*self.container_cmd, "image", "inspect", name]).stdout
        return json.loads(output)[0]["Id"]

    def pull_image(self, name: str) -> None:
        attempts = self.args.pull_attempts
        timeout = self.args.pull_timeout
        for attempt in range(attempts):
            started = time.monotonic()
            self.log(f"Pulling {name} (attempt {attempt + 1}/{attempts}, timeout {timeout}s)")
            try:
                self.run([*self.container_cmd, "pull", name], timeout=timeout)
                self.log(f"Pulled {name} in {time.monotonic() - started:.1f}s")
                return
            except (DeployError, subprocess.TimeoutExpired) as error:
                elapsed = time.monotonic() - started
                self.log(
                    f"Pull failed for {name} (attempt {attempt + 1}/{attempts}, {elapsed:.1f}s): "
                    f"{error_summary(error)}"
                )
                if attempt + 1 == attempts:
                    raise
                time.sleep(2 ** attempt)

    def actual_image(self, component: str, *, require_running: bool = True) -> str:
        output = self.run([*self.container_cmd, "inspect", f"litegrid-{component}"]).stdout
        details = json.loads(output)[0]
        if require_running and not details["State"].get("Running"):
            raise DeployError(f"Existing {component} container is not running")
        return details["Image"]

    def schema_versions(self) -> list[str]:
        sql = (
            "SELECT CASE WHEN to_regclass('public.schema_migrations') IS NULL "
            "THEN '' ELSE COALESCE((SELECT string_agg(version, E'\\n' ORDER BY version) "
            "FROM schema_migrations), '') END"
        )
        result = self.run(
            [
                *self.container_cmd,
                "exec",
                "litegrid-postgres",
                "sh",
                "-c",
                f'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "{sql}"',
            ],
            timeout=60,
        )
        return [line.strip() for line in result.stdout.splitlines() if line.strip()]

    def backup_database(self, label: str) -> Path:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
        target = self.backups_dir / f"litegrid-{stamp}-{label}.sql.gz"
        fd, temporary = tempfile.mkstemp(dir=self.backups_dir, prefix=".backup-", suffix=".sql.gz")
        os.close(fd)
        cmd = [
            *self.container_cmd,
            "exec",
            "litegrid-postgres",
            "sh",
            "-c",
            'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges',
        ]
        try:
            proc = subprocess.Popen(cmd, cwd=self.root, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            assert proc.stdout is not None
            try:
                with gzip.open(temporary, "wb", compresslevel=6) as gz_file:
                    shutil.copyfileobj(proc.stdout, gz_file, length=65536)
                returncode = proc.wait(timeout=self.args.backup_timeout)
            except BaseException:
                proc.kill()
                proc.wait()
                raise
            if returncode != 0:
                raise DeployError(f"Database backup failed (exit {returncode})")
            os.chmod(temporary, 0o600)
            os.replace(temporary, target)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)

        self._rotate_backups()
        self.log(f"Database backup saved: {target.name}")
        return target

    def _rotate_backups(self) -> None:
        keep = self.args.keep_backups
        if keep <= 0:
            return
        files = sorted(
            (p for p in self.backups_dir.glob("litegrid-*.sql.gz") if p.is_file()),
            key=lambda p: p.name,
            reverse=True,
        )
        for stale in files[keep:]:
            stale.unlink(missing_ok=True)

    def restore_database(self, backup_path: Path) -> None:
        if not self.args.yes_i_understand_data_loss:
            raise DeployError("Refusing to overwrite database without --yes-i-understand-data-loss")
        resolved = backup_path.resolve()
        if not resolved.is_file():
            raise DeployError(f"Backup file not found: {resolved}")
        self.log(f"Restoring database from {resolved.name}")
        cmd = [
            *self.container_cmd,
            "exec",
            "-i",
            "litegrid-postgres",
            "sh",
            "-c",
            'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        ]
        proc = subprocess.Popen(cmd, cwd=self.root, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        assert proc.stdin is not None
        try:
            with gzip.open(resolved, "rb") as gz_file:
                shutil.copyfileobj(gz_file, proc.stdin, length=65536)
            proc.stdin.close()
            returncode = proc.wait(timeout=self.args.backup_timeout)
        except BaseException:
            proc.kill()
            proc.wait()
            raise
        if returncode != 0:
            raise DeployError(f"Database restore failed (exit {returncode})")
        self._append_history("restore-db", resolved.name, "-", "-", "ok")
        self.log("Database restored successfully")

    def snapshot_live_config(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        for rel in CONFIG_FILES:
            src = self.root / rel
            if src.exists():
                dst = folder / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)
        if not (folder / "docker-compose.yml").exists():
            raise DeployError(f"Missing live docker-compose.yml in {self.root}")
        if self.images_file.exists():
            shutil.copyfile(self.images_file, folder / self.images_file.name)

    def write_image_override(self, folder: Path, manifest: dict) -> None:
        services = {name: {"image": manifest[f"{name}_image"]} for name in ("api", "web")}
        write_json(folder / ".release-images.json", {"services": services})

    def install_config(self, folder: Path) -> None:
        for rel in CONFIG_FILES:
            src = folder / rel
            dst = self.root / rel
            if src.exists():
                atomic_write(dst, src.read_text(encoding="utf-8"), mode=0o644)
        override = folder / ".release-images.json"
        atomic_write(self.images_file, override.read_text(encoding="utf-8"), mode=0o644)

    def current(self) -> dict:
        require_running = not bool(self.args.rollback)
        if self.current_path.exists():
            recorded = json.loads(self.current_path.read_text(encoding="utf-8"))
            for component in ("api", "web"):
                live_id = normalize_image_id(self.actual_image(component, require_running=require_running))
                expected_id = normalize_image_id(self.inspect_image(recorded[f"{component}_image"]))
                if live_id != expected_id:
                    raise DeployError(
                        f"Live {component} image differs from recorded release; reconcile before deploying"
                    )
            return recorded

        baseline = {
            "version": f"bootstrap-{uuid.uuid4().hex[:12]}",
            "revision": None,
            "api_image": self.actual_image("api", require_running=require_running),
            "web_image": self.actual_image("web", require_running=require_running),
            "component_versions": {"api": None, "web": None},
            "component_revisions": {"api": None, "web": None},
            "schema_versions": self.schema_versions(),
        }
        folder = self.state / "versions" / baseline["version"]
        self.snapshot_live_config(folder)
        self.write_image_override(folder, baseline)
        write_json(folder / "manifest.json", baseline)
        write_json(self.current_path, baseline)
        self.log(f"Captured initial baseline archive: {baseline['version']}")
        return baseline

    def fetch_direct(self, url: str) -> tuple[bytes, str]:
        """Bypass HTTP_PROXY/HTTPS_PROXY so verification checks real site reachability."""
        request = Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "litegrid-deploy-check"})
        with build_opener(ProxyHandler({})).open(request, timeout=15) as response:
            return response.read(), response.headers.get("Content-Type", "")

    def verify(self, manifest: dict) -> None:
        for component in ("api", "web"):
            expected_id = normalize_image_id(self.inspect_image(manifest[f"{component}_image"]))
            live_id = normalize_image_id(self.actual_image(component))
            if live_id != expected_id:
                raise DeployError(f"Wrong {component} image is running")

        base = self.args.site_url.rstrip("/") + "/"
        health_bytes, _ = self.fetch_direct(urljoin(base, "api/health"))
        if json.loads(health_bytes).get("status") != "ok":
            raise DeployError("API /api/health did not return status=ok")

        body, content_type = self.fetch_direct(base)
        parser = AssetParser()
        parser.feed(body.decode("utf-8"))
        if "text/html" not in content_type or not parser.has_title or not parser.urls:
            raise DeployError("Index page is missing HTML, <title>, or asset references")

        base_netloc = urlsplit(base).netloc
        own_assets = sorted(
            urljoin(base, asset)
            for asset in parser.urls
            if urlsplit(urljoin(base, asset)).netloc == base_netloc
        )
        if not own_assets:
            raise DeployError("Index page has no same-origin assets to verify")
        for asset_url in own_assets:
            content, asset_type = self.fetch_direct(asset_url)
            if not content or "text/html" in asset_type:
                raise DeployError(f"Asset returned empty body or HTML fallback: {asset_url}")

    def wait_healthy(self, manifest: dict) -> None:
        for attempt in range(self.args.health_attempts):
            try:
                self.verify(manifest)
                return
            except (DeployError, OSError, ValueError) as error:
                if attempt + 1 == self.args.health_attempts:
                    raise DeployError(f"Release verification failed: {error}") from error
                time.sleep(self.args.health_interval)

    def reload_nginx_proxy(self) -> None:
        if self.args.skip_nginx_proxy_reload:
            return
        inspect = self.run(
            [*self.container_cmd, "inspect", "-f", "{{.State.Running}}", "nginx-proxy"],
            check=False,
            timeout=15,
        )
        if inspect.returncode != 0 or inspect.stdout.strip().lower() != "true":
            self.log("nginx-proxy container not running; skipping reverse-proxy reload")
            return
        self.run([*self.container_cmd, "exec", "nginx-proxy", "nginx", "-t"], timeout=30)
        self.run([*self.container_cmd, "exec", "nginx-proxy", "nginx", "-s", "reload"], timeout=30)

    def switch_containers(self, manifest: dict) -> None:
        self.compose(manifest, "up", "-d", "--no-build", "--no-deps", "api")
        # Always recreate web so Nginx resolves the refreshed litegrid-api container IP (avoids 502).
        self.compose(manifest, "up", "-d", "--no-build", "--no-deps", "--force-recreate", "web")
        self.reload_nginx_proxy()

    def _append_history(self, action: str, version: str, api_image: str, web_image: str, status: str) -> None:
        actor = os.environ.get("GITHUB_ACTOR") or os.environ.get("USER") or "local"
        reason = (self.args.reason or "").replace("\n", " ").strip()
        ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        line = f"{ts} | {action} | {version} | {status} | actor={actor} | api={api_image} | web={web_image}"
        if reason:
            line += f" | reason={reason}"
        self.history_path.parent.mkdir(parents=True, exist_ok=True)
        with open(self.history_path, "a", encoding="utf-8") as stream:
            stream.write(line + "\n")

    def output(self, status: str, backup_file: Path | None = None) -> None:
        print(f"Deployment status: {status}", flush=True)
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
                stream.write(f"status={status}\n")
                if backup_file is not None:
                    stream.write(f"backup={backup_file.name}\n")
        if os.environ.get("GITHUB_STEP_SUMMARY") and self.current_path.exists():
            current = json.loads(self.current_path.read_text(encoding="utf-8"))
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
                stream.write(f"\n### Deployment: **{status}**\n\n")
                for key in ("version", "revision", "api_image", "web_image"):
                    stream.write(f"- **{key}**: `{current.get(key, 'unknown')}`\n")
                schemas = current.get("schema_versions") or []
                latest_schema = schemas[-1] if schemas else "none"
                stream.write(f"- **schema**: `{latest_schema}` ({len(schemas)} applied)\n")
                if backup_file is not None:
                    stream.write(f"- **backup**: `{backup_file.name}`\n")

    def execute(self) -> None:
        self.state.mkdir(parents=True, exist_ok=True)
        with open(self.state / "deploy.lock", "a", encoding="utf-8") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.args.restore_db:
                self.restore_database(self.args.restore_db)
                return
            if self.paused_path.exists() and not self.args.rollback and not self.args.resume:
                raise DeployError(
                    "Deployment is paused after a manual rollback; re-run with --resume and --manifest to continue"
                )
            if self.pending_path.exists():
                pending = json.loads(self.pending_path.read_text(encoding="utf-8"))
                current = json.loads(self.current_path.read_text(encoding="utf-8")) if self.current_path.exists() else {}
                if current.get("transaction") == pending.get("transaction"):
                    self.pending_path.unlink()
                else:
                    raise DeployError(
                        "Unfinished deployment recorded in .releases/pending.json; reconcile production before retrying"
                    )
            self.transaction()

    def _resolve_rollback_target(self, target: str) -> str:
        if target == "previous":
            if not self.previous_path.exists():
                raise DeployError("No previous healthy release recorded in .releases/previous")
            resolved = self.previous_path.read_text(encoding="utf-8").strip()
            if not VERSION_RE.fullmatch(resolved):
                raise DeployError("Corrupted .releases/previous pointer")
            return resolved
        return target

    def _prepare_forward_candidate(self, previous: dict) -> dict | None:
        candidate = json.loads(self.args.manifest.read_text(encoding="utf-8"))
        if not VERSION_RE.fullmatch(candidate.get("version", "")) or not REVISION_RE.fullmatch(
            candidate.get("revision", "")
        ):
            raise DeployError("Manifest requires a safe version and 40-char commit SHA")

        for component in ("api", "web"):
            image = candidate.get(f"{component}_image", "")
            pattern = rf"ghcr\.io/vod-studio/litegrid-{component}@sha256:[a-f0-9]{{64}}\Z"
            if not re.fullmatch(pattern, image):
                raise DeployError(f"Manifest {component}_image must be a GHCR digest")

        source_root = self.args.source_root
        source_head = self.run(["git", "rev-parse", "--verify", "HEAD"], cwd=source_root).stdout.strip()
        if source_head != candidate["revision"]:
            raise DeployError("Source checkout HEAD does not match candidate revision")

        tracked = [str(p) for p in CONFIG_FILES]
        self.run(["git", "ls-files", "--error-unmatch", "--", *tracked], cwd=source_root)
        clean = self.run(["git", "diff", "--quiet", "HEAD", "--", *tracked], cwd=source_root, check=False)
        if clean.returncode != 0:
            raise DeployError("Source deployment config differs from committed revision")

        current_rev = previous.get("revision")
        if current_rev and current_rev != candidate["revision"]:
            older = self.run(
                ["git", "merge-base", "--is-ancestor", candidate["revision"], current_rev],
                cwd=source_root,
                check=False,
            )
            if older.returncode == 0:
                for component in ("api", "web"):
                    if self.args.component not in ("both", component):
                        continue
                    deployed_rev = previous.get("component_revisions", {}).get(component, current_rev)
                    included = (
                        self.run(
                            ["git", "merge-base", "--is-ancestor", candidate["revision"], deployed_rev],
                            cwd=source_root,
                            check=False,
                        )
                        if deployed_rev
                        else None
                    )
                    if included is None or included.returncode != 0:
                        raise DeployError(
                            "Newer config is live while selected component is older; deploy a complete release"
                        )
                self.output("superseded")
                return None
            if older.returncode != 1:
                raise DeployError("Cannot determine git ancestry between live and candidate revisions")
            forward = self.run(
                ["git", "merge-base", "--is-ancestor", current_rev, candidate["revision"]],
                cwd=source_root,
                check=False,
            )
            if forward.returncode != 0:
                raise DeployError("Candidate is not a descendant of live release; use explicit rollback")

        candidate["component_versions"] = dict(previous.get("component_versions") or {})
        candidate["component_revisions"] = dict(
            previous.get("component_revisions") or {name: previous.get("revision") for name in ("api", "web")}
        )
        for component in ("api", "web"):
            if self.args.component in ("both", component):
                candidate["component_versions"][component] = candidate["version"]
                candidate["component_revisions"][component] = candidate["revision"]
            else:
                candidate[f"{component}_image"] = previous[f"{component}_image"]
        return candidate

    def transaction(self) -> None:
        if not (self.root / ".env").is_file():
            raise DeployError(f"Missing production .env in {self.root}")

        previous = self.current()
        rollback_arg = self.args.rollback
        if rollback_arg:
            if self.args.component != "both":
                raise DeployError("Rollback restores a complete release; --component must be both")
            rollback_version = self._resolve_rollback_target(rollback_arg)
            source = self.state / "versions" / rollback_version
            manifest_file = source / "manifest.json"
            if not manifest_file.is_file():
                raise DeployError(f"Archived release not found: {rollback_version}")
            candidate = json.loads(manifest_file.read_text(encoding="utf-8"))
        else:
            rollback_version = None
            prepared = self._prepare_forward_candidate(previous)
            if prepared is None:
                return
            candidate = prepared
            source = self.args.source_root

        tx_id = uuid.uuid4().hex
        action = "rollback" if rollback_version else "deploy"
        self.log(f"Starting {action} transaction {tx_id[:12]} for {candidate['version']} (component={self.args.component})")
        candidate["transaction"] = tx_id

        workspace = self.state / "transactions" / tx_id
        old_config = workspace / "previous"
        new_config = workspace / "candidate"
        self.snapshot_live_config(old_config)
        self.write_image_override(old_config, previous)
        write_json(old_config / "manifest.json", previous)

        new_config.mkdir(parents=True)
        for rel in CONFIG_FILES:
            src = source / rel
            if src.exists():
                dst = new_config / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)
        if not (new_config / "docker-compose.yml").exists():
            raise DeployError(f"Missing docker-compose.yml in source: {source}")
        self.write_image_override(new_config, candidate)

        self.log("Validating compose configuration")
        self.compose(candidate, "config", "--quiet", config_root=new_config, timeout=60)

        for component in ("api", "web"):
            image = candidate[f"{component}_image"]
            if not rollback_version and DIGEST_RE.fullmatch(image):
                self.pull_image(image)
            else:
                self.inspect_image(image)

        archive = self.state / "versions" / candidate["version"]
        if archive.exists():
            recorded = json.loads((archive / "manifest.json").read_text(encoding="utf-8"))
            if any(recorded.get(k) != candidate.get(k) for k in ("revision", "api_image", "web_image")):
                raise DeployError(f"Version {candidate['version']} already identifies a different release")

        backup_file: Path | None = None
        if not rollback_version and not self.args.skip_backup:
            short_sha = candidate["revision"][:7]
            backup_file = self.backup_database(short_sha)

        if rollback_version:
            write_json(
                self.paused_path,
                {
                    "reason": self.args.reason or "manual_rollback",
                    "rollback": rollback_version,
                    "transaction": tx_id,
                    "paused_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                },
            )

        run_migration = not rollback_version and self.args.component in ("both", "api")
        pending = {
            "transaction": tx_id,
            "previous": str(old_config),
            "candidate": candidate,
            "backup": str(backup_file) if backup_file else None,
            "phase": "migration" if run_migration else "preparing",
        }
        write_json(self.pending_path, pending)

        switched = False
        try:
            if run_migration:
                self.log("Running standalone database migrations (/app/litegrid-migrate)")
                self.compose(
                    candidate,
                    "run",
                    "--rm",
                    "--no-deps",
                    "--entrypoint",
                    "/app/litegrid-migrate",
                    "api",
                    config_root=new_config,
                    timeout=300,
                )
            candidate["schema_versions"] = self.schema_versions()
            pending["phase"] = "switching"
            write_json(self.pending_path, pending)

            switched = True
            self.log("Installing config and switching containers")
            self.install_config(new_config)
            self.switch_containers(candidate)

            self.log(f"Verifying release directly against {self.args.site_url}")
            self.wait_healthy(candidate)

            write_json(new_config / "manifest.json", candidate)
            if not archive.exists():
                archive.parent.mkdir(parents=True, exist_ok=True)
                os.replace(new_config, archive)
            if previous["version"] != candidate["version"]:
                atomic_write(self.previous_path, previous["version"] + "\n")
            write_json(self.current_path, candidate)
            self.pending_path.unlink(missing_ok=True)
            self._append_history(action, candidate["version"], candidate["api_image"], candidate["web_image"], "ok")
        except BaseException as error:
            if switched:
                self.log(
                    f"Deployment failed ({error_summary(error)}); restoring previous release {previous['version']}"
                )
                with ignore_termination():
                    try:
                        self.install_config(old_config)
                        self.switch_containers(previous)
                        self.wait_healthy(previous)
                        previous["schema_versions"] = self.schema_versions()
                        write_json(self.current_path, previous)
                        self.pending_path.unlink(missing_ok=True)
                        self._append_history(
                            action,
                            candidate["version"],
                            candidate["api_image"],
                            candidate["web_image"],
                            f"auto-rolled-back-to:{previous['version']}",
                        )
                        self.output("rolled_back", backup_file=backup_file)
                    except BaseException as recovery_error:
                        self._append_history(
                            action,
                            candidate["version"],
                            candidate["api_image"],
                            candidate["web_image"],
                            "recovery-failed",
                        )
                        raise DeployError(
                            f"Deploy failed: {error_summary(error)}; restoration failed: "
                            f"{error_summary(recovery_error)}; pending record retained"
                        ) from error
            elif pending["phase"] != "migration":
                self.pending_path.unlink(missing_ok=True)
            else:
                self._append_history(
                    action,
                    candidate["version"],
                    candidate["api_image"],
                    candidate["web_image"],
                    "migration-failed",
                )
            raise

        if self.args.resume:
            self.paused_path.unlink(missing_ok=True)
        self.output("rolled_back" if rollback_version else "deployed", backup_file=backup_file)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--manifest", type=Path, help="Path to verified release-manifest.json")
    mode.add_argument("--rollback", help="Archived release version or 'previous'")
    mode.add_argument("--restore-db", type=Path, help="Manual-only path to a .sql.gz backup file")

    parser.add_argument("--yes-i-understand-data-loss", action="store_true", help="Required with --restore-db")
    parser.add_argument("--resume", action="store_true", help="Resume forward deploys after a manual rollback")
    parser.add_argument("--reason", default="", help="Optional audit note recorded in history.log")
    parser.add_argument("--source-root", type=Path, default=Path.cwd())
    parser.add_argument("--component", choices=("both", "api", "web"), default="both")
    parser.add_argument("--deploy-dir", type=Path, default=Path("/root/docker/litegrid"))
    parser.add_argument("--site-url", default="https://litegrid.xunrua.top")
    parser.add_argument("--runtime", choices=("auto", "docker", "podman"), default="auto")
    parser.add_argument("--health-attempts", type=int, default=15)
    parser.add_argument("--health-interval", type=float, default=4.0)
    parser.add_argument("--pull-attempts", type=int, default=3)
    parser.add_argument("--pull-timeout", type=int, default=300)
    parser.add_argument("--backup-timeout", type=int, default=300)
    parser.add_argument("--keep-backups", type=int, default=14)
    parser.add_argument("--skip-backup", action="store_true")
    parser.add_argument("--skip-nginx-proxy-reload", action="store_true")

    args = parser.parse_args(argv)
    if args.resume and not args.manifest:
        parser.error("--resume requires --manifest")
    if args.rollback is not None:
        if args.rollback != "previous" and not VERSION_RE.fullmatch(args.rollback):
            parser.error("Invalid rollback version")
        if args.component != "both":
            parser.error("Rollback restores a complete release; --component must be both")
    if args.health_attempts < 1 or args.health_interval < 0:
        parser.error("--health-attempts must be >= 1 and --health-interval must be >= 0")
    if args.pull_attempts < 1 or args.pull_timeout < 1:
        parser.error("--pull-attempts and --pull-timeout must be >= 1")
    args.source_root = args.source_root.resolve()
    return args


def main(argv: list[str] | None = None) -> int:
    def interrupted(signum: int, _frame: object) -> None:
        raise InterruptedError(f"Deployment interrupted by signal {signum}")

    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, interrupted)

    try:
        Deployment(parse_args(argv)).execute()
    except (DeployError, InterruptedError, OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"::error::{error_summary(error)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
