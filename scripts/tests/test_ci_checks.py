"""Unit tests for CI gate and release-manifest helper scripts."""

import importlib.util
from pathlib import Path
import unittest


CI_DIR = Path(__file__).resolve().parents[1] / "ci"


def _load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, CI_DIR / filename)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


check_group = _load("check_job_group", "check-job-group.py")
check_ci = _load("check_ci_results", "check-ci-results.py")
evidence = _load("release_evidence", "release-evidence.py")


class CheckJobGroupTest(unittest.TestCase):
    def test_all_success_and_optional_skipped(self) -> None:
        needs = {
            "lint": {"result": "success"},
            "test": {"result": "success"},
            "image": {"result": "skipped"},
        }
        check_group.check(needs, frozenset({"image"}))

    def test_required_skipped_fails(self) -> None:
        needs = {"lint": {"result": "success"}, "test": {"result": "skipped"}}
        with self.assertRaisesRegex(ValueError, "test: expected success"):
            check_group.check(needs)


class CheckCIResultsTest(unittest.TestCase):
    def _base(self, *, api="false", web="false", infra="false"):
        return {
            "runner": {"result": "success"},
            "changes": {"result": "success", "outputs": {"api": api, "web": web, "infrastructure": infra}},
            "infrastructure": {"result": "success"},
            "backend": {"result": "success" if api == "true" else "skipped"},
            "frontend": {"result": "success" if web == "true" else "skipped"},
            "dependency-scan": {"result": "success" if (api == "true" or web == "true") else "skipped"},
        }

    def test_docs_only_passes(self) -> None:
        check_ci.check(self._base())

    def test_full_run_passes(self) -> None:
        check_ci.check(self._base(api="true", web="true", infra="true"))

    def test_selected_side_skipped_fails(self) -> None:
        needs = self._base(api="true")
        needs["backend"] = {"result": "skipped"}
        with self.assertRaisesRegex(ValueError, "backend: expected success"):
            check_ci.check(needs)


class ReleaseEvidenceTest(unittest.TestCase):
    def test_build_and_validate(self) -> None:
        sha = "a" * 40
        api_d = "sha256:" + "1" * 64
        web_d = "sha256:" + "2" * 64
        manifest = evidence.build_manifest(
            revision=sha,
            api_digest=api_d,
            web_digest=web_d,
            run_id="12345",
            run_attempt="2",
            workflow_sha=sha,
        )
        self.assertEqual(manifest["version"], "sha-aaaaaaa")
        self.assertEqual(manifest["api_image"], f"ghcr.io/vod-studio/litegrid-api@{api_d}")
        validated = evidence.validate_manifest(
            manifest,
            expected_revision=sha,
            expected_run_id="12345",
            expected_run_attempt="2",
        )
        self.assertEqual(validated, manifest)

    def test_mismatch_rejected(self) -> None:
        sha = "a" * 40
        manifest = evidence.build_manifest(
            revision=sha,
            api_digest="sha256:" + "1" * 64,
            web_digest="sha256:" + "2" * 64,
            run_id="12345",
            run_attempt="1",
            workflow_sha=sha,
        )
        with self.assertRaisesRegex(ValueError, "run_attempt"):
            evidence.validate_manifest(manifest, expected_run_attempt="2")


if __name__ == "__main__":
    unittest.main()
