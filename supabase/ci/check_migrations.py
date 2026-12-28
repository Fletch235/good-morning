"""
Fails if a migration that exists on the base branch was edited, renamed or
deleted. Supabase won't run an applied file again, so only new files are allowed.

Local run: python supabase/ci/check_migrations.py origin/main
"""

import subprocess
import sys

base = sys.argv[1]
diff = subprocess.run(
    [
        "git",
        "diff",
        "--name-status",
        "--no-renames",
        f"{base}...HEAD",
        "--",
        ":(top)supabase/migrations",
    ],
    stdout=subprocess.PIPE,
    text=True,
    check=True,
)
offending = [line for line in diff.stdout.splitlines() if not line.startswith("A\t")]
if offending:
    print(*offending, sep="\n")
    sys.exit("Applied migrations are append-only. Add a new file instead.")
