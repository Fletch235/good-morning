"""
Each probe inserts zero rows: Postgres still requires a unique index on the
on_conflict columns, but NOT NULL columns can't fail it.
"""

import ast
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def table_and_conflict_columns(upsert: ast.Call) -> tuple[str, str]:
    keywords = {keyword.arg: keyword.value for keyword in upsert.keywords}
    match upsert.func.value, keywords.get("on_conflict"):
        case (
            ast.Call(func=ast.Attribute(attr="table"), args=[ast.Constant(value=str(table))]),
            ast.Constant(value=str(columns)),
        ):
            return table, columns
    sys.exit('Expected .table("<name>").upsert(..., on_conflict="<columns>") with literal strings.')


found = False
for path in sorted((ROOT / "fetcher").glob("*.py")):
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if not (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "upsert"
        ):
            continue
        found = True
        print(f"fetcher/{path.name}:{node.lineno}", flush=True)
        table, columns = table_and_conflict_columns(node)
        sql = f"""
            begin;
            insert into public.{table} select * from public.{table} where false
              on conflict ({columns}) do nothing;
            rollback;
        """
        subprocess.run(["psql", "-v", "ON_ERROR_STOP=1"], input=sql, text=True, check=True)

if not found:
    sys.exit("No upsert found in fetcher/*.py, so nothing was checked.")
