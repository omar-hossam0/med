"""Deterministic tests for the Scheduler Agent.

The LLM is NEVER called here: `scheduler_api._triage_batch` is replaced with a
fixture. These tests prove the SOFTWARE contract and the assignment algorithm.
They say nothing about clinical accuracy.

Run from the repository root:

    ./.venv-scheduler/Scripts/python.exe -m pytest scheduler_tests -q
"""

from __future__ import annotations

import runpy
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import scheduler_api as api

UTC = timezone.utc
NOW = datetime(2026, 12, 7, 20, 0, tzinfo=UTC)
AUTH = {"X-API-Key": api.SCHEDULER_API_KEY}


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


def triage(level=5, wait=720, review=False, flags=None, reason="Synthetic classification."):
    return api.TriageResult(
        urgency_level=level,
        red_flags=flags or [],
        max_safe_wait_hours=wait,
        reason=reason,
        needs_human_review=review,
    )


def patient(pid, case="Synthetic case.", filldate=None, name=None):
    return {
        "id": pid,
        "name": name or f"Patient {pid}",
        "case": case,
        "filldate": filldate or NOW,
    }


def json_patient(pid, case="Synthetic case.", filldate=None):
    """Same as `patient`, but JSON-serialisable for HTTP calls."""
    return {
        "id": pid,
        "name": f"Patient {pid}",
        "case": case,
        "filldate": (filldate or NOW).isoformat(),
    }


def run(patients, slots, triages):
    """Run the real LangGraph with a deterministic triage fixture."""
    iterator = iter(triages)
    api._triage_batch = lambda cases: [next(iterator) for _ in cases]
    result = api.graph.invoke({"now": NOW, "patients": patients, "freedate": list(slots)})
    return result["schedule"]


@pytest.fixture(autouse=True)
def _offline_triage(monkeypatch):
    # Also cover HTTP success cases that do not go through run().
    monkeypatch.setattr(api, "_triage_batch", lambda cases: [triage() for _ in cases])


# ---------------------------------------------------------------------------
# Rank and slot assignment
# ---------------------------------------------------------------------------


def test_ranks_are_sequential_and_one_based():
    slots = [NOW + timedelta(days=1), NOW + timedelta(days=1, minutes=30)]
    rows = run([patient("a"), patient("b")], slots, [triage(5), triage(5)])
    assert [r["rank"] for r in rows] == [1, 2]


def test_more_slots_than_patients_leaves_no_empty_rows():
    slots = [NOW + timedelta(days=1, minutes=30 * i) for i in range(5)]
    rows = run([patient("a")], slots, [triage(5)])
    assert len(rows) == 1
    assert rows[0]["appointment"] == slots[0]


def test_more_patients_than_slots_produces_waiting_list():
    slots = [NOW + timedelta(days=1)]
    rows = run([patient("a"), patient("b")], slots, [triage(5), triage(5)])
    assigned = [r for r in rows if r["appointment"] is not None]
    waiting = [r for r in rows if r["appointment"] is None]
    assert len(assigned) == 1
    assert len(waiting) == 1
    assert waiting[0]["status_code"] == "waiting_list"


def test_no_slots_yields_waiting_list_not_an_invented_time():
    rows = run([patient("a"), patient("b")], [], [triage(4), triage(5)])
    assert all(r["appointment"] is None for r in rows)
    assert {r["status_code"] for r in rows} == {"waiting_list"}
    # Waiting list is ordered by urgency then booking time.
    assert [r["patient_id"] for r in rows] == ["a", "b"]


def test_single_slot_uses_one_hour_lookahead():
    slot = NOW + timedelta(days=1)
    rows = run(
        [patient("a"), patient("b")],
        [slot],
        [triage(5), triage(5)],
    )
    assert rows[0]["appointment"] == slot


# ---------------------------------------------------------------------------
# Ordering policy (unchanged from the prototype)
# ---------------------------------------------------------------------------


def test_equal_urgency_assigns_oldest_booking_first():
    older = NOW - timedelta(hours=10)
    newer = NOW - timedelta(hours=2)
    slots = [NOW + timedelta(days=1), NOW + timedelta(days=1, minutes=30)]
    rows = run(
        [patient("newer", filldate=newer), patient("older", filldate=older)],
        slots,
        [triage(5), triage(5)],
    )
    assert rows[0]["patient_id"] == "older"


def test_adjacent_level_tolerance_allows_older_lower_urgency_case():
    """Levels 3-5 tolerate one level: an older level-4 case may precede a level-3."""
    older = NOW - timedelta(hours=1)
    newer = NOW - timedelta(minutes=10)
    # Both deadlines are far beyond the next slot, so nobody is "at risk" and
    # the adjacent-level tolerance is what decides.
    slots = [NOW + timedelta(hours=1)]
    rows = run(
        [patient("level3", filldate=newer), patient("level4", filldate=older)],
        slots,
        [triage(3, 48), triage(4, 168)],
    )
    assert rows[0]["patient_id"] == "level4"


def test_levels_one_and_two_get_no_tolerance():
    older = NOW - timedelta(hours=30)
    newer = NOW - timedelta(hours=1)
    slots = [NOW + timedelta(hours=2)]
    rows = run(
        [patient("level2", filldate=newer), patient("level3", filldate=older)],
        slots,
        [triage(2, 4), triage(3, 48)],
    )
    assert rows[0]["patient_id"] == "level2"


def test_at_risk_patient_is_moved_up():
    """A patient whose deadline precedes the NEXT slot is chosen first."""
    at_risk = patient("at-risk", filldate=NOW - timedelta(hours=3))  # deadline NOW+1h
    relaxed = patient("relaxed", filldate=NOW - timedelta(hours=40))
    # The first slot still precedes the deadline; the NEXT one is far away.
    slots = [NOW + timedelta(minutes=30), NOW + timedelta(days=2)]
    rows = run([at_risk, relaxed], slots, [triage(2, 4), triage(3, 48)])
    assert rows[0]["patient_id"] == "at-risk"
    assert rows[0]["status_code"] == "moved_up"


def test_slot_exactly_at_deadline_is_not_late():
    p = patient("a", filldate=NOW)
    slot = NOW + timedelta(hours=48)
    rows = run([p], [slot], [triage(3, 48)])
    assert rows[0]["appointment"] == slot
    assert rows[0]["status_code"] != "after_estimated_wait"


def test_slot_after_deadline_is_flagged():
    p = patient("a", filldate=NOW)
    slot = NOW + timedelta(hours=49)
    rows = run([p], [slot], [triage(3, 48)])
    assert rows[0]["status_code"] == "after_estimated_wait"
    assert rows[0]["needs_human_review"] is True


# ---------------------------------------------------------------------------
# Irregular slot spacing (the corrected at-risk window)
# ---------------------------------------------------------------------------


def test_irregular_slots_use_the_next_actual_slot():
    """A patient is at risk if the NEXT slot already passes their deadline.

    Slots are 1h apart then 10 days apart. The patient's deadline sits between
    slot 1 and slot 2, so the second (far) slot makes them at risk — the old
    constant-gap rule would have looked only 1 hour ahead and missed it.
    """
    first = NOW + timedelta(hours=2)
    second = NOW + timedelta(days=10)
    p = patient("deadline-between", filldate=NOW)  # deadline = NOW + 4h
    other = patient("routine", filldate=NOW - timedelta(hours=1))
    rows = run([p, other], [first, second], [triage(2, 4), triage(5, 720)])
    # Slot 1 goes to the at-risk level-2 patient.
    assert rows[0]["patient_id"] == "deadline-between"
    assert rows[0]["status_code"] == "moved_up"


def test_last_slot_reuses_the_final_interval():
    slots = [NOW + timedelta(hours=1), NOW + timedelta(hours=1, minutes=30)]
    p = patient("a", filldate=NOW)
    rows = run([p], slots, [triage(5, 720)])
    assert rows[0]["appointment"] == slots[0]


# ---------------------------------------------------------------------------
# Emergency and human review
# ---------------------------------------------------------------------------


def test_emergency_gets_no_appointment_and_escalates():
    rows = run(
        [patient("critical"), patient("routine")],
        [NOW + timedelta(days=1)],
        [triage(1, 0), triage(5, 720)],
    )
    critical = rows[0]
    assert critical["patient_id"] == "critical"
    assert critical["appointment"] is None
    assert critical["status_code"] == "emergency_escalation"
    assert critical["needs_human_review"] is True
    # The emergency must not consume the ordinary slot.
    assert rows[1]["appointment"] == NOW + timedelta(days=1)


def test_human_review_flag_survives_assignment():
    rows = run([patient("a")], [NOW + timedelta(days=1)], [triage(5, 720, review=True)])
    assert rows[0]["needs_human_review"] is True
    assert rows[0]["status_code"] == "review_required"


def test_human_review_flag_survives_waiting_list():
    rows = run([patient("a")], [], [triage(4, 168, review=True)])
    assert rows[0]["status_code"] == "waiting_list"
    assert rows[0]["needs_human_review"] is True


def test_human_review_flag_survives_late_assignment():
    rows = run(
        [patient("a", filldate=NOW)],
        [NOW + timedelta(days=10)],
        [triage(3, 48, review=True)],
    )
    assert rows[0]["status_code"] == "after_estimated_wait"
    assert rows[0]["needs_human_review"] is True


# ---------------------------------------------------------------------------
# Metadata and contract bounds
# ---------------------------------------------------------------------------


def test_response_exposes_diagnostic_metadata():
    rows = run([patient("a", filldate=NOW - timedelta(hours=2))], [NOW + timedelta(days=1)], [triage(4, 168)])
    row = rows[0]
    for key in ("score", "max_safe_wait_hours", "latest_safe_slot", "needs_human_review", "status_code"):
        assert key in row
    # Aging contributes at most 19 points on top of the level base score.
    assert 40 <= row["score"] <= 59


def test_wait_estimate_contradicting_the_level_is_clamped_and_reviewed():
    t = api._enforce_wait_bounds(triage(3, 500))
    assert t.max_safe_wait_hours == 48
    assert t.needs_human_review is True


def test_wait_estimate_within_bounds_is_untouched():
    t = api._enforce_wait_bounds(triage(3, 24))
    assert t.max_safe_wait_hours == 24
    assert t.needs_human_review is False


def test_negative_wait_is_rejected_by_the_schema():
    with pytest.raises(Exception):
        api.TriageResult(
            urgency_level=3, red_flags=[], max_safe_wait_hours=-1, reason="x", needs_human_review=False
        )


def test_utc_normalisation_of_naive_and_aware_values():
    naive = datetime(2026, 12, 7, 20, 0)
    aware = datetime(2026, 12, 7, 22, 0, tzinfo=timezone(timedelta(hours=2)))
    assert api.to_utc(naive) == NOW
    assert api.to_utc(aware) == NOW


# ---------------------------------------------------------------------------
# HTTP contract
# ---------------------------------------------------------------------------


@pytest.fixture()
def client():
    return TestClient(api.app)


def test_startup_loads_only_scheduler_file_and_requires_provider_key(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY")
    with patch("dotenv.load_dotenv", return_value=False) as load:
        with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
            runpy.run_path(api.__file__)
    load.assert_called_once_with(
        dotenv_path=Path(api.__file__).resolve().with_name(".env.scheduler"), override=False
    )


def test_startup_rejects_reusing_provider_key_for_service_auth(monkeypatch):
    monkeypatch.setenv("SCHEDULER_API_KEY", api.GROQ_API_KEY)
    with pytest.raises(RuntimeError, match="SCHEDULER_API_KEY must be separate"):
        runpy.run_path(api.__file__)


def test_health_is_liveness_only(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_missing_service_key_disables_protected_routes(client, monkeypatch):
    monkeypatch.setattr(api, "SCHEDULER_API_KEY", "")
    payload = {"patients": [json_patient("a")], "freedate": []}
    assert client.get("/health").status_code == 200
    for response in (
        client.get("/ready", headers=AUTH),
        client.post("/schedule", json=payload, headers=AUTH),
    ):
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "scheduler_unavailable"


def test_ready_requires_the_service_key(client):
    assert client.get("/ready").status_code == 401
    ok = client.get("/ready", headers=AUTH)
    assert ok.status_code == 200
    body = ok.json()
    assert body["service_key_configured"] is True
    assert body["model"] == "openai/gpt-oss-120b"


def test_schedule_requires_the_service_key(client):
    payload = {"patients": [json_patient("a")], "freedate": []}
    assert client.post("/schedule", json=payload).status_code == 401
    assert client.post("/schedule", json=payload, headers={"X-API-Key": "wrong"}).status_code == 401


def test_schedule_rejects_duplicate_patient_ids(client):
    payload = {
        "patients": [json_patient("a"), json_patient("a")],
        "freedate": [],
        "now": NOW.isoformat(),
    }
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code in (400, 422)


def test_schedule_rejects_duplicate_slots(client):
    slot = (NOW + timedelta(days=1)).isoformat()
    payload = {"patients": [json_patient("a")], "freedate": [slot, slot], "now": NOW.isoformat()}
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code in (400, 422)


def test_schedule_rejects_past_slots(client):
    payload = {
        "patients": [json_patient("a")],
        "freedate": ["2020-01-01T09:00:00Z"],
        "now": NOW.isoformat(),
    }
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"


def test_schedule_rejects_blank_case(client):
    payload = {
        "patients": [{"id": "a", "name": "Demo", "case": "   ", "filldate": NOW.isoformat()}],
        "freedate": [],
        "now": NOW.isoformat(),
    }
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code in (400, 422)


def test_schedule_accepts_an_empty_slot_list(client):
    payload = {"patients": [json_patient("a")], "freedate": [], "now": NOW.isoformat()}
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code == 200
    row = response.json()["schedule"][0]
    assert row["appointment"] is None
    assert row["status_code"] == "waiting_list"


def test_provider_failure_is_sanitized(client):
    def boom(_cases):
        raise RuntimeError("upstream secret detail: sk-do-not-leak")

    api._triage_batch = boom
    payload = {"patients": [json_patient("a")], "freedate": [], "now": NOW.isoformat()}
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code == 502
    body = response.json()
    assert body["error"]["code"] == "provider_error"
    assert "sk-do-not-leak" not in str(body)


def test_timeout_is_reported_as_504(client):
    def timeout(_cases):
        raise TimeoutError("read timeout")

    api._triage_batch = timeout
    payload = {"patients": [json_patient("a")], "freedate": [], "now": NOW.isoformat()}
    response = client.post("/schedule", json=payload, headers=AUTH)
    assert response.status_code == 504
    assert response.json()["error"]["code"] == "provider_timeout"
