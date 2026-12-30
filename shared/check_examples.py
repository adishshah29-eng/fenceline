"""Check that every file in examples/ matches its schema.

examples/command.go_to_zone.json is checked against schemas/command.schema.json.
"""
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

HERE = Path(__file__).parent


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> int:
    problems = []
    used = set()
    examples = sorted((HERE / "examples").glob("*.json"))
    for example in examples:
        name = example.name.split(".")[0]
        schema = HERE / "schemas" / f"{name}.schema.json"
        if not schema.exists():
            problems.append(f"{example.name}: no schema called {schema.name}")
            continue
        used.add(schema.name)
        for error in Draft202012Validator(load(schema)).iter_errors(load(example)):
            where = "/".join(map(str, error.path)) or "(top level)"
            problems.append(f"{example.name}: {where}: {error.message}")

    for schema in (HERE / "schemas").glob("*.schema.json"):
        if schema.name not in used:
            problems.append(f"{schema.name}: has no example")

    site = load(HERE / "zones.json")
    box = site["boundary"]
    for name, zone in site["zones"].items():
        if not (box["x_min"] <= zone["x"] <= box["x_max"] and box["y_min"] <= zone["y"] <= box["y_max"]):
            problems.append(f"zones.json: {name} is outside the boundary")

    if not examples:
        problems.append("no examples found")
    for problem in problems:
        print("PROBLEM", problem)
    if not problems:
        print(f"OK: {len(examples)} examples match their schemas")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
