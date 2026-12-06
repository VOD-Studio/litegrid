#!/usr/bin/env python3
"""Create and validate immutable GHCR release-manifest.json evidence files."""

import argparse
import json
import os
from pathlib import Path
import re
import sys


SHA_RE = re.compile(r"[a-f0-9]{40}\Z")
DIGEST_RE = re.compile(r"sha256:[a-f0-9]{64}\Z")
IMAGE_PREFIX = "ghcr.io/vod-studio/litegrid-"
VERSION_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z")


def _require_match(pattern: re.Pattern[str], value: str, label: str) -> str:
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise ValueError(f"Invalid {label}: {value!r}")
    return value


def _normalize_image(component: str, raw: str) -> str:
    prefix = f"{IMAGE_PREFIX}{component}@"
    if raw.startswith(prefix):
        digest = raw.removeprefix(prefix)
    else:
        digest = raw
    _require_match(DIGEST_RE, digest, f"{component} digest")
    return f"{prefix}{digest}"


def build_manifest(
    *,
    revision: str,
    api_digest: str,
    web_digest: str,
    run_id: str,
    run_attempt: str,
    workflow_sha: str,
    version: str | None = None,
) -> dict:
    sha = _require_match(SHA_RE, revision, "revision")
    wf_sha = _require_match(SHA_RE, workflow_sha, "workflow_sha")
    if not str(run_id).isdigit() or not str(run_attempt).isdigit():
        raise ValueError("run_id and run_attempt must be numeric")
    resolved_version = version or f"sha-{sha[:7]}"
    _require_match(VERSION_RE, resolved_version, "version")
    return {
        "version": resolved_version,
        "revision": sha,
        "api_image": _normalize_image("api", api_digest),
        "web_image": _normalize_image("web", web_digest),
        "verification": {
            "run_id": int(run_id),
            "run_attempt": int(run_attempt),
            "workflow_sha": wf_sha,
        },
    }


def validate_manifest(
    manifest: dict,
    *,
    expected_revision: str | None = None,
    expected_run_id: str | None = None,
    expected_run_attempt: str | None = None,
) -> dict:
    if not isinstance(manifest, dict):
        raise ValueError("Manifest must be a JSON object")
    verification = manifest.get("verification")
    if not isinstance(verification, dict):
        raise ValueError("Manifest missing verification metadata")

    rebuilt = build_manifest(
        version=manifest.get("version"),
        revision=manifest.get("revision", ""),
        api_digest=manifest.get("api_image", ""),
        web_digest=manifest.get("web_image", ""),
        run_id=str(verification.get("run_id", "")),
        run_attempt=str(verification.get("run_attempt", "")),
        workflow_sha=verification.get("workflow_sha", ""),
    )
    if expected_revision and rebuilt["revision"] != expected_revision:
        raise ValueError(f"Manifest revision {rebuilt['revision']} != expected {expected_revision}")
    if expected_run_id and str(rebuilt["verification"]["run_id"]) != str(expected_run_id):
        raise ValueError(
            f"Manifest run_id {rebuilt['verification']['run_id']} != expected {expected_run_id}"
        )
    if expected_run_attempt and str(rebuilt["verification"]["run_attempt"]) != str(expected_run_attempt):
        raise ValueError(
            f"Manifest run_attempt {rebuilt['verification']['run_attempt']} != expected {expected_run_attempt}"
        )
    return rebuilt


def _write_github_outputs(manifest: dict) -> None:
    target = os.environ.get("GITHUB_OUTPUT")
    if not target:
        return
    with open(target, "a", encoding="utf-8") as stream:
        stream.write(f"version={manifest['version']}\n")
        stream.write(f"revision={manifest['revision']}\n")
        stream.write(f"api_image={manifest['api_image']}\n")
        stream.write(f"web_image={manifest['web_image']}\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    create_cmd = sub.add_parser("create")
    create_cmd.add_argument("--revision", required=True)
    create_cmd.add_argument("--api-digest", required=True)
    create_cmd.add_argument("--web-digest", required=True)
    create_cmd.add_argument("--run-id", required=True)
    create_cmd.add_argument("--run-attempt", required=True)
    create_cmd.add_argument("--workflow-sha", required=True)
    create_cmd.add_argument("--version")
    create_cmd.add_argument("--output", type=Path, required=True)

    verify_cmd = sub.add_parser("verify")
    verify_cmd.add_argument("--manifest", type=Path, required=True)
    verify_cmd.add_argument("--expected-revision")
    verify_cmd.add_argument("--expected-run-id")
    verify_cmd.add_argument("--expected-run-attempt")
    verify_cmd.add_argument("--retag-version")
    verify_cmd.add_argument("--output", type=Path)

    args = parser.parse_args(argv)
    try:
        if args.command == "create":
            manifest = build_manifest(
                revision=args.revision,
                api_digest=args.api_digest,
                web_digest=args.web_digest,
                run_id=args.run_id,
                run_attempt=args.run_attempt,
                workflow_sha=args.workflow_sha,
                version=args.version,
            )
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        else:
            raw = json.loads(args.manifest.read_text(encoding="utf-8"))
            manifest = validate_manifest(
                raw,
                expected_revision=args.expected_revision,
                expected_run_id=args.expected_run_id,
                expected_run_attempt=args.expected_run_attempt,
            )
            if args.retag_version:
                _require_match(VERSION_RE, args.retag_version, "retag_version")
                manifest["version"] = args.retag_version
            if args.output:
                args.output.parent.mkdir(parents=True, exist_ok=True)
                args.output.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        _write_github_outputs(manifest)
        print(
            f"release-manifest OK: {manifest['version']} ({manifest['revision'][:7]}) "
            f"run={manifest['verification']['run_id']} attempt={manifest['verification']['run_attempt']}"
        )
        return 0
    except (OSError, ValueError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
