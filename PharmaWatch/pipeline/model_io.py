"""Shared interchange for the offline analysis commands."""
import argparse
import json
import os
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "data" / "sample"
VERSION = "1.0"
NAMESPACE = uuid.UUID("b685ce7a-0cc2-408a-8244-38e43fec9ff2")


def arguments(description):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--out", type=Path, default=Path(os.getenv("PW_DATA_DIR", DEFAULT)))
    parser.add_argument("--reference", type=Path)
    return parser


def reference(args):
    path = args.reference or args.out / "reference.json"
    with path.open() as src:
        return json.load(src)


def uid(*parts):
    return str(uuid.uuid5(NAMESPACE, "|".join(map(str, parts))))


def write(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w") as out:
        json.dump(value, out, indent=2, allow_nan=False)
        out.write("\n")
    tmp.replace(path)


def dump_rows(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with tmp.open("w") as dest:
        for row in rows:
            dest.write(json.dumps(row, separators=(",", ":"), allow_nan=False) + "\n")
    tmp.replace(path)


def load_rows(path):
    with path.open() as src:
        return [json.loads(line) for line in src if line.strip()]


def metric(out, name, values, as_of):
    path = out / "metrics.json"
    rows = json.loads(path.read_text()) if path.exists() else []
    rows = [x for x in rows if x["name"] != name]
    rows.append(dict(name=name, version=VERSION, metrics_json=values,
                     trained_at=as_of[:10] + "T00:00:00Z"))
    write(path, rows)


def event_day(report):
    return date.fromisoformat(report["created_at"][:10])


def age_band(age):
    return "unknown" if age is None else "0-17" if age < 18 else "18-39" if age < 40 else "40-59" if age < 60 else "60+"


def clean(x):
    return str(x).strip().lower()
