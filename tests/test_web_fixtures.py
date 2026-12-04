"""The site's fixture and example result files must keep the shape of a MEDS-DEV result blob.

The TypeScript tests run against these files, so if they drifted from MEDS-DEV's format (see
``MEDS_DEV.results.Result``), the site could pass its tests and still fail on real data.
"""

import json
import re
from datetime import UTC, datetime
from pathlib import Path

import pytest

WEB = Path(__file__).parent.parent / "web"
FIXTURES = WEB / "src" / "fixtures"
REQUIRED = {"dataset": str, "task": str, "model": str, "timestamp": str, "version": str, "result": dict}
JSON_BLOCK_RE = re.compile(r"```json\s*\n(.*?)\n```", re.DOTALL)  # as in MEDS-DEV's process_submission.py


def check_blob(blob: dict) -> None:
    """Asserts that ``blob`` has the fields, types and metric layout of a MEDS-DEV result."""
    for key, kind in REQUIRED.items():
        assert isinstance(blob.get(key), kind), f"{key!r} must be a {kind.__name__}: {blob.get(key)!r}"
    assert datetime.fromisoformat(blob["timestamp"]) < datetime.now(UTC)
    for weighting, metrics in blob["result"].items():
        assert isinstance(metrics, dict), weighting
        for name, value in metrics.items():
            assert value is None or isinstance(value, float | int), f"{weighting}.{name} = {value!r}"


def test_accepted_fixture_is_keyed_by_issue_number():
    """The accepted fixture is an ``all_results.json``: result blobs keyed by issue number.

    Like the live file, it holds bare NaN values, which Python's json reads as float nan.
    """
    results = json.loads((FIXTURES / "all_results.json").read_text())
    assert results and all(key.isdigit() for key in results)
    for blob in results.values():
        check_blob(blob)


def test_pending_fixture_issues_carry_a_parseable_json_block():
    """Each pending-issue fixture but one carries a result in a fenced ```json block."""
    issues = json.loads((FIXTURES / "issues.json").read_text())
    readable = [m for i in issues if (m := JSON_BLOCK_RE.search(i["body"].replace("\r\n", "\n")))]
    assert len(readable) == len(issues) - 1  # one issue deliberately has no JSON block
    for match in readable:
        check_blob(json.loads(match.group(1)))


@pytest.mark.parametrize(
    "path", [FIXTURES / "local_result.json", WEB / "local-results" / "examples" / "ask_meds_result.json"]
)
def test_ask_meds_examples_look_like_ask_meds_results(path: Path):
    """The Ask-MEDS examples are valid results with Ask-MEDS's version prefix and model name."""
    blob = json.loads(path.read_text())
    check_blob(blob)
    assert blob["version"].startswith("unearth-ai-")
    assert blob["model"] == "meds_tab/medsboost"
