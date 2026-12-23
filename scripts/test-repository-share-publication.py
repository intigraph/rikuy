#!/usr/bin/env python3
"""Packaging/readback refusal controls; synthetic data is not native acceptance.

# arming: ci; release asset publication contract invokes this script.
"""

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


publisher = load("publisher_test", ROOT / "publish_repository_share.py")
verifier = load("verifier_test", ROOT / "verify-repository-share.py")


class Publication(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.stage = self.root / "stage"
        self.stage.mkdir()
        recipe = {
            "model": "model.onnx",
            "model_sha256": "a" * 64,
            "tokenizer_sha256": "b" * 64,
            "dimension": 384,
        }
        (self.stage / "manifest.json").write_text(json.dumps({"embedding": recipe}))
        for name in ("export.nt", "manifest.ttl", "shapes.ttl", "queries.ttl"):
            (self.stage / name).write_text("# synthetic fixture only\n")
        self.archive = self.root / "rikuy-v1.2.3-repository.pendant.tar.gz"
        self.revision = "1" * 40

    def prepare(self):
        publisher.package(self.stage, self.archive)
        sha = publisher.digest(self.archive)
        self.archive.with_name(self.archive.name + ".sha256").write_text(
            sha + "  " + self.archive.name + "\n"
        )
        self.proof = {
            "schema": "quipu.repository-share-producer/v1",
            "source_repository": "scbrown/rikuy",
            "source_revision": self.revision,
            "release_tag": "v1.2.3",
            "archive_sha256": sha,
            "destination": "outward",
            "quipu_sha256": "2" * 64,
            "quipu_server_sha256": "5" * 64,
            "bobbin_sha256": "3" * 64,
            "engine_source_revision": "4" * 40,
        }
        self.proof_path = self.archive.with_name(self.archive.name + ".provenance.json")
        self.proof_path.write_text(json.dumps(self.proof))

    def test_deterministic_archive_and_exact_readback(self):
        self.prepare()
        other = self.root / "second.tar.gz"
        publisher.package(self.stage, other)
        self.assertEqual(self.archive.read_bytes(), other.read_bytes())
        self.assertEqual(
            verifier.verify(self.root, "v1.2.3", self.revision)["source_revision"],
            self.revision,
        )

    def test_component_release_tag_uses_exact_assets_and_source(self):
        tag = "rikuy-v0.2.0"
        self.archive = self.root / ("rikuy-" + tag + "-repository.pendant.tar.gz")
        self.prepare()
        self.proof["release_tag"] = tag
        self.proof_path.write_text(json.dumps(self.proof))
        calls = []

        def download(args, **kwargs):
            calls.append(args)
            folder = Path(args[args.index("--dir") + 1])
            for path in (self.archive, self.proof_path,
                         self.archive.with_name(self.archive.name + ".sha256")):
                shutil.copyfile(path, folder / path.name)
            return subprocess.CompletedProcess(args, 0)

        result = verifier.wait(tag, self.revision, attempts=1, run=download)
        self.assertEqual(result["release_tag"], tag)
        self.assertEqual(calls[0][3], tag)
        self.assertIn(self.archive.name, calls[0])
        with patch.object(publisher, "held", return_value=False), patch.object(
            publisher, "command", return_value="different-source"
        ) as command, self.assertRaisesRegex(ValueError, "exact clean release"):
            publisher.publish(tag, self.revision, self.root / "output")
        command.assert_called_once()
        self.assertFalse((self.root / "output").exists())

    def test_foreign_component_tags_refuse_before_lookup(self):
        for tag in ("bobbin-v0.2.0", "rikuy-v0.2.0/extra", "rikuy-v0.2", "../v0.2.0"):
            with self.subTest(tag=tag):
                with self.assertRaisesRegex(ValueError, "invalid release identity"):
                    verifier.verify(self.root, tag, self.revision)
                with patch.object(verifier.subprocess, "run") as run:
                    with self.assertRaisesRegex(ValueError, "invalid release identity"):
                        verifier.wait(tag, self.revision, run=run)
                    run.assert_not_called()
                with patch.object(publisher, "held", return_value=False), patch.object(
                    publisher, "command"
                ) as command, self.assertRaisesRegex(ValueError, "release tag"):
                    publisher.publish(tag, self.revision, self.root / "output")
                command.assert_not_called()

    def test_unsupported_forge_refuses_before_lookup_or_build(self):
        for forge in ("forgejo", "gitlab", "GitHub", "", None):
            with self.subTest(forge=forge), patch.object(
                publisher, "held", return_value=False
            ), patch.object(publisher, "command") as command, patch.object(
                verifier.subprocess, "run"
            ) as run:
                with self.assertRaisesRegex(ValueError, "unsupported release forge"):
                    publisher.publish(
                        "v1.2.3", self.revision, self.root / "output", forge=forge
                    )
                with self.assertRaisesRegex(ValueError, "unsupported release forge"):
                    verifier.wait("v1.2.3", self.revision, run=run, forge=forge)
                command.assert_not_called()
                run.assert_not_called()
        self.assertFalse((self.root / "output").exists())

    def test_github_release_commands_are_exact(self):
        provider = publisher.forge_releases.releases("github")
        self.assertEqual(
            provider.assets_command("o/r", "v1"),
            ["gh", "release", "view", "v1", "--repo", "o/r", "--json", "assets"],
        )
        self.assertEqual(
            provider.upload_command("o/r", "v1", ["a", "b"]),
            ["gh", "release", "upload", "v1", "--repo", "o/r", "a", "b"],
        )
        self.assertEqual(
            provider.download_command("o/r", "v1", "d", ["a", "b"]),
            ["gh", "release", "download", "v1", "--repo", "o/r", "--dir", "d",
             "--pattern", "a", "--pattern", "b"],
        )

    def test_required_members_and_recipe(self):
        (self.stage / "queries.ttl").unlink()
        with self.assertRaisesRegex(ValueError, "required nonempty"):
            publisher.check_share(self.stage)
        (self.stage / "queries.ttl").write_text("# query")
        (self.stage / "manifest.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "provider-byte"):
            publisher.check_share(self.stage)

    def test_text_line_span_and_private_members_refuse(self):
        for predicate in ("content", "startLine", "endLine"):
            (self.stage / "export.nt").write_text(
                "<https://example.org/s> <http://aegis.gastown.local/ontology/"
                + predicate
                + '> "body" .\n'
            )
            with (
                self.subTest(predicate=predicate),
                self.assertRaisesRegex(ValueError, "duplicates source"),
            ):
                publisher.check_share(self.stage)
        (self.stage / "export.nt").write_text("# empty synthetic")
        (self.stage / "policy-token").write_text("not a real token")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            publisher.check_share(self.stage)

    def test_foreign_repository_and_wrong_source_refuse(self):
        self.prepare()
        for field, value in [
            ("source_repository", "scbrown/quipu"),
            ("source_revision", "f" * 40),
            ("release_tag", "v9.9.9"),
            ("archive_sha256", "f" * 64),
        ]:
            self.proof_path.write_text(json.dumps({**self.proof, field: value}))
            with (
                self.subTest(field=field),
                self.assertRaisesRegex(ValueError, "provenance mismatch"),
            ):
                verifier.verify(self.root, "v1.2.3", self.revision)

    def test_checksum_refuses(self):
        self.prepare()
        self.archive.with_name(self.archive.name + ".sha256").write_text("wrong")
        with self.assertRaisesRegex(ValueError, "checksum"):
            verifier.verify(self.root, "v1.2.3", self.revision)

    def test_hold_absent_and_dangling_symlink_before_any_build(self):
        hold = self.root / "hold"
        with patch.dict(publisher.os.environ, {"QUIPU_SHARE_HOLD_FILE": str(hold)}):
            self.assertFalse(publisher.held())
            hold.symlink_to(self.root / "missing-target")
            self.assertTrue(publisher.held())
            with self.assertRaisesRegex(ValueError, "held before"):
                publisher.publish(
                    "invalid-tag", "invalid-revision", self.root / "output"
                )
            self.assertFalse((self.root / "output").exists())

    def test_unreadable_hold_fails_closed(self):
        with patch.object(
            Path, "lstat", side_effect=PermissionError("synthetic denied")
        ), self.assertRaisesRegex(ValueError, "cannot inspect publication hold"):
            publisher.held()

    def test_readonly_verifier_keeps_nonpython_checkout_clean(self):
        source = self.root / "clean-source"
        (source / "scripts/forge").mkdir(parents=True)
        for name in (
            "verify-repository-share.py",
            "publish_repository_share.py",
            "forge/releases.py",
            "build-repository-share.py",
            "build-repository-knowledge.py",
        ):
            shutil.copyfile(ROOT / name, source / "scripts" / name)
        subprocess.run(["git", "init", "-q", str(source)], check=True)
        subprocess.run(["git", "-C", str(source), "add", "."], check=True)
        subprocess.run(
            [
                "git",
                "-C",
                str(source),
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.org",
                "commit",
                "-qm",
                "fixture",
            ],
            check=True,
        )
        environment = dict(os.environ)
        environment.pop("PYTHONDONTWRITEBYTECODE", None)
        result = subprocess.run(
            [
                sys.executable,
                str(source / "scripts/verify-repository-share.py"),
                "not-a-release",
                "a" * 40,
            ],
            cwd=source,
            env=environment,
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("invalid release identity", result.stderr)
        status = subprocess.check_output(
            ["git", "-C", str(source), "status", "--porcelain"], text=True
        )
        self.assertEqual(status, "")

    def test_wait_is_bounded(self):
        calls, pauses = [], []

        class Result:
            returncode = 1

        def run(args, **kwargs):
            calls.append(args)
            return Result()

        with self.assertRaisesRegex(ValueError, "bounded"):
            verifier.wait(
                "v1.2.3", self.revision, attempts=2, pause=pauses.append, run=run
            )
        self.assertEqual(len(calls), 2)
        self.assertEqual(pauses, [30])


def load_tests(loader, tests, pattern):
    provider_tests = load("repository_embedding_controls", ROOT / "test-repository-share-embedding.py")
    tests.addTests(loader.loadTestsFromModule(provider_tests))
    return tests


class CommandStderr(unittest.TestCase):
    """A failed tool's own stderr must reach this process's stderr."""

    def run_command(self, code):
        import contextlib
        import io
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            try:
                return publisher.command([sys.executable, "-c", code]), err.getvalue(), None
            except subprocess.CalledProcessError as error:
                return None, err.getvalue(), error

    def test_failed_command_surfaces_its_stderr_and_still_raises(self):
        out, err, error = self.run_command(
            "import sys; sys.stderr.write('HTTP 422: asset name already exists'); sys.exit(3)")
        self.assertIsNotNone(error)
        self.assertEqual(error.returncode, 3)
        self.assertIn("HTTP 422: asset name already exists", err)
        self.assertIn("exited 3", err)

    def test_failed_command_stderr_is_bounded(self):
        _, err, error = self.run_command("import sys; sys.stderr.write('x' * 20000 + 'TAIL'); sys.exit(1)")
        self.assertIsNotNone(error)
        self.assertIn("TAIL", err)
        self.assertLess(len(err), 8500)

    def test_success_returns_stdout_and_stays_quiet(self):
        out, err, error = self.run_command("print('ok')")
        self.assertIsNone(error)
        self.assertEqual(out, "ok\n")
        self.assertEqual(err, "")


if __name__ == "__main__":
    unittest.main()
