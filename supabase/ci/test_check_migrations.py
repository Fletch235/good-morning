import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("check_migrations.py")
APPLIED = "supabase/migrations/20260101000000_applied.sql"


class CheckMigrationsTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.repo = Path(directory.name)
        self.git("init", "-b", "main")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.com")
        self.git("config", "core.autocrlf", "false")
        self.git("config", "commit.gpgsign", "false")
        self.applied = self.repo / APPLIED
        self.applied.parent.mkdir(parents=True)
        self.applied.write_text("create table a (id int);\n")
        self.commit()
        self.git("switch", "-c", "change")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-m", "change")

    def check(self, base="main"):
        return subprocess.run(
            [sys.executable, str(SCRIPT), base],
            cwd=self.repo,
            capture_output=True,
            text=True,
        )

    def assert_rejected(self):
        self.commit()
        result = self.check()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(APPLIED, result.stdout)

    def test_modified(self):
        self.applied.write_text("create table a (id bigint);\n")
        self.assert_rejected()

    def test_added(self):
        self.applied.with_name("20260102000000_new.sql").write_text("select 1;\n")
        self.commit()
        result = self.check()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_deleted(self):
        self.applied.unlink()
        self.assert_rejected()

    def test_renamed(self):
        self.applied.rename(self.applied.with_name("20260102000000_renamed.sql"))
        self.assert_rejected()

    def test_unknown_base_ref(self):
        self.assertNotEqual(self.check("no-such-ref").returncode, 0)


if __name__ == "__main__":
    unittest.main()
