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


TABLE_SECTIONS = {
    "parameters",
    "other_parameters",
    "attributes",
    "raises",
    "returns",
    "yields",
    "receives",
    "warns",
}


def check_docstring(doc: dict | None) -> None:
    """Asserts that ``doc`` is ``None`` or a docstring as MEDS-DEV's ``collate_api`` writes it."""
    if doc is None:
        return
    for section in doc["sections"]:
        kind = section["kind"]
        if kind == "text":
            assert isinstance(section["text"], str)
        elif kind == "admonition":
            assert isinstance(section["title"], str) and isinstance(section["text"], str)
        elif kind == "examples":
            assert all(i["kind"] in {"text", "code"} and isinstance(i["text"], str) for i in section["items"])
        else:
            assert kind in TABLE_SECTIONS, kind
            for item in section["items"]:
                assert set(item) == {"name", "annotation", "description"}, item
                assert isinstance(item["description"], str)


def check_member(member: dict, parent: str) -> None:
    """Asserts that ``member`` (and its class members) has the fields of an api.json member."""
    assert member["kind"] in {"class", "function", "attribute"}
    assert member["path"] == f"{parent}.{member['name']}"
    assert isinstance(member["signature"], str)
    for key in ("lineno", "endlineno"):
        assert member[key] is None or isinstance(member[key], int)
    check_docstring(member["docstring"])
    assert member["members"] == [] or member["kind"] == "class"
    for child in member["members"]:
        check_member(child, member["path"])


def test_docs_fixture_is_keyed_by_repository_path():
    """``docs.json`` maps each MEDS-DEV repository path to its title and verbatim Markdown."""
    docs = json.loads((FIXTURES / "docs.json").read_text())
    assert "README.md" in docs
    for key, page in docs.items():
        assert page == {"path": key, "title": page["title"], "markdown": page["markdown"]}
        assert isinstance(page["title"], str) and isinstance(page["markdown"], str)


def test_api_fixture_follows_the_api_json_schema():
    """``api.json`` lists the package's modules sorted by path, each with its members."""
    api = json.loads((FIXTURES / "api.json").read_text())
    assert api["package"] == "MEDS_DEV"
    paths = [m["path"] for m in api["modules"]]
    assert paths == sorted(paths)
    for module in api["modules"]:
        assert module["kind"] == "module" and module["file"].startswith("src/MEDS_DEV/")
        check_docstring(module["docstring"])
        for member in module["members"]:
            check_member(member, module["path"])
