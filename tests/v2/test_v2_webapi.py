"""V2 Studio API tests: examples solve to proven optima matching oracles."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from optimind.v2.webapi import EXAMPLES, app


@pytest.fixture()
def client() -> TestClient:
    return TestClient(app)


def test_health(client: TestClient):
    r = client.get("/api/v2/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["engine"] == "optimind-v2"


def test_examples_endpoint(client: TestClient):
    r = client.get("/api/v2/examples")
    assert r.status_code == 200
    assert set(r.json()) == {"knapsack", "assignment", "jobshop"}


@pytest.mark.parametrize("ptype", ["knapsack", "assignment", "jobshop"])
def test_solve_examples_reach_proven_optimum(client: TestClient, ptype: str):
    problem = EXAMPLES[ptype]
    r = client.post(
        "/api/v2/solve",
        json={"problem": problem, "budget": {"max_wall_seconds": 10}, "strategy": "fixed-portfolio"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["problem_type"] == ptype
    entries = {e["solver"]: e for e in body["entries"]}
    assert entries["cp-sat"]["status"] == "OPTIMAL"

    # every incumbent entry must be independently verified valid
    for e in body["entries"]:
        if e["objective"] is not None:
            assert e["valid"] is True, e

    # cross-check against the brute-force oracle
    ro = client.post("/api/v2/oracle", json={"problem": problem})
    assert ro.status_code == 200
    oracle_body = ro.json()
    assert oracle_body["ok"] is True
    orc = oracle_body["oracle"]
    expected = orc.get("objective", orc.get("makespan"))
    assert entries["cp-sat"]["objective"] == expected


def test_solve_rejects_unknown_schema(client: TestClient):
    r = client.post("/api/v2/solve", json={"problem": {"foo": 1}})
    assert r.status_code == 200
    assert r.json()["ok"] is False


def test_solve_honors_budget_cap(client: TestClient):
    problem = EXAMPLES["knapsack"]
    r = client.post("/api/v2/solve", json={"problem": problem, "budget": {"max_wall_seconds": 300}})
    assert r.status_code == 200  # upper bound accepted
    r2 = client.post("/api/v2/solve", json={"problem": problem, "budget": {"max_wall_seconds": 0}})
    assert r2.status_code == 422  # pydantic rejects gt=0
