import os
from datetime import datetime, timedelta, timezone
from typing import Literal, TypedDict

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

load_dotenv()

GROQ_API_KEY = os.environ.get("GROQ_API_KEY")
if not GROQ_API_KEY:
    raise RuntimeError("GROQ_API_KEY is missing. Put it in your .env file.")

llm = ChatOpenAI(
    model="openai/gpt-oss-120b",
    api_key=GROQ_API_KEY,
    base_url="https://api.groq.com/openai/v1",
)


class TriageResult(BaseModel):
    urgency_level: Literal[1, 2, 3, 4, 5]
    red_flags: list[str] = Field(description="Danger signs found in the case text")
    max_safe_wait_hours: int = Field(description="Max hours this patient can safely wait")
    reason: str = Field(description="One short sentence explaining the level")
    needs_human_review: bool = Field(description="True if the text is vague or incomplete")


Priority_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """
You are a hospital triage assistant. Your ONLY job is to classify how urgent a
patient's case is, so a scheduling system can order appointments.
You do NOT diagnose and you do NOT give medical advice.

Urgency levels:
1 = Critical: life-threatening, needs immediate care (cardiac arrest signs, severe
    breathing difficulty, stroke signs, heavy uncontrolled bleeding, loss of
    consciousness, severe trauma, seizure now). max_safe_wait_hours = 0
2 = Emergent: could deteriorate quickly (chest pain, high fever in infant,
    severe pain, pregnancy bleeding, deep wound, suspected fracture).
    max_safe_wait_hours <= 4
3 = Urgent: needs care today or tomorrow (persistent fever, infection signs,
    moderate pain, worsening chronic condition). max_safe_wait_hours <= 48
4 = Semi-urgent: stable but should be seen within days. max_safe_wait_hours <= 168
5 = Routine: follow-up, checkup, refill, stable chronic care.
    max_safe_wait_hours <= 720

Rules:
- The case may be written in Arabic, English, or a mix. Understand both.
- Base the level ONLY on the case text. Waiting time is handled by the system.
- If any red flag appears, never choose a level lower in urgency than 3.
- When unsure between two levels, choose the MORE urgent one.
- If the description is vague, missing key details, or contradictory, set
  needs_human_review = true.
- Keep `reason` to one short sentence.
"""),
    ("human", "Case description:\n{case}"),
])

triage_llm = llm.with_structured_output(TriageResult)

BASE_SCORE = {1: 100, 2: 80, 3: 60, 4: 40, 5: 20}


class SchedulerState(TypedDict, total=False):
    now: datetime
    patients: list[dict]
    freedate: list[datetime]
    scored: list[dict]
    schedule: list[dict]


def score_patients(state: SchedulerState):
    now = state.get("now") or datetime.now(timezone.utc)
    patients = state["patients"]

    triages = (Priority_PROMPT | triage_llm).batch(
        [{"case": p["case"]} for p in patients]
    )

    scored = []
    for p, t in zip(patients, triages):
        waited_h = max((now - p["filldate"]).total_seconds() / 3600, 0)
        ratio = waited_h / max(t.max_safe_wait_hours, 1)
        aging = min(ratio * 15, 19)
        score = 1000 if t.urgency_level == 1 else BASE_SCORE[t.urgency_level] + aging

        scored.append({
            **p,
            "level": t.urgency_level,
            "score": round(score, 1),
            "reason": t.reason,
            "red_flags": t.red_flags,
            "needs_human_review": t.needs_human_review,
            "latest_safe_slot": p["filldate"] + timedelta(hours=t.max_safe_wait_hours),
        })
    return {"scored": scored}


def assign_slots(state: SchedulerState):
    now = state.get("now") or datetime.now(timezone.utc)
    slots = sorted(state["freedate"])
    pending = list(state["scored"])
    schedule: list[dict] = []

    def add_row(p, appt, status):
        schedule.append({
            "rank": len(schedule) + 1,
            "patient_id": p["id"],
            "patient": p["name"],
            "level": p["level"],
            "booked_at": p["filldate"],
            "appointment": appt,
            "status": status,
            "reason": p["reason"],
            "red_flags": p["red_flags"],
        })

    # 1) Critical cases: immediately
    for p in sorted([p for p in pending if p["level"] == 1], key=lambda x: x["filldate"]):
        add_row(p, now, "IMMEDIATE - Emergency")
    pending = [p for p in pending if p["level"] != 1]

    gap = (slots[1] - slots[0]) if len(slots) > 1 else timedelta(hours=1)

    # 2) Fill slots one by one
    for slot in slots:
        if not pending:
            break

        # patients who can't safely wait until the next slot
        at_risk = [p for p in pending if p["latest_safe_slot"] < slot + gap]

        if at_risk:
            chosen = min(at_risk, key=lambda p: (p["level"], p["latest_safe_slot"]))
            why = "Moved up: safe waiting time is almost over"
        else:
            worst = min(p["level"] for p in pending)
            tolerance = 0 if worst <= 2 else 1  # very urgent cases get no leniency
            competitors = [p for p in pending if p["level"] <= worst + tolerance]
            chosen = min(competitors, key=lambda p: p["filldate"])  # booked first
            why = "OK"

        pending.remove(chosen)
        status = why
        if slot > chosen["latest_safe_slot"]:
            status = "After the safe time - Human review needed"
        elif chosen["needs_human_review"]:
            status = "Human review needed"
        add_row(chosen, slot, status)

    # 3) No slot left
    for p in sorted(pending, key=lambda x: (x["level"], x["filldate"])):
        add_row(p, None, "Waiting list")

    return {"schedule": schedule}


builder = StateGraph(SchedulerState)
builder.add_node("score_patients", score_patients)
builder.add_node("assign_slots", assign_slots)
builder.add_edge(START, "score_patients")
builder.add_edge("score_patients", "assign_slots")
builder.add_edge("assign_slots", END)
graph = builder.compile()

class PatientIn(BaseModel):
    id: int | str
    name: str
    case: str = Field(min_length=1, description="Case description (Arabic or English)")
    filldate: datetime | None = Field(
        default=None, description="Booking time. Defaults to now if omitted."
    )


class ScheduleRequest(BaseModel):
    patients: list[PatientIn] = Field(min_length=1)
    freedate: list[datetime] = Field(description="Available appointment slots")
    now: datetime | None = Field(default=None, description="Defaults to current UTC time")

    model_config = {
        "json_schema_extra": {
            "example": {
                "patients": [
                    {"id": 1, "name": "Ahmed", "case": "Routine checkup, no complaints.",
                     "filldate": "2026-12-06T18:00:00Z"},
                    {"id": 2, "name": "Omar", "case": "ألم شديد في الصدر وصعوبة في التنفس من نص ساعة.",
                     "filldate": "2026-12-07T18:00:00Z"},
                ],
                "freedate": ["2026-12-07T22:00:00Z", "2026-12-08T01:00:00Z"],
            }
        }
    }


class ScheduleRow(BaseModel):
    rank: int
    patient_id: int | str
    patient: str
    level: int
    booked_at: datetime
    appointment: datetime | None
    status: str
    reason: str
    red_flags: list[str]


class ScheduleResponse(BaseModel):
    generated_at: datetime
    schedule: list[ScheduleRow]


app = FastAPI(title="Hospital Appointment Scheduler", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # restrict this in production
    allow_methods=["*"],
    allow_headers=["*"],
)


def to_utc(dt: datetime) -> datetime:
    """Treat naive datetimes as UTC, convert aware ones to UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@app.get("/health")
def health():
    return {"status": "ok"}


# Plain `def` (not async) so FastAPI runs the blocking LLM calls in a threadpool.
@app.post("/schedule", response_model=ScheduleResponse)
def create_schedule(req: ScheduleRequest):
    now = to_utc(req.now) if req.now else datetime.now(timezone.utc)

    patients = [
        {
            "id": p.id,
            "name": p.name,
            "case": p.case,
            "filldate": to_utc(p.filldate) if p.filldate else now,
        }
        for p in req.patients
    ]
    freedate = [to_utc(d) for d in req.freedate]

    try:
        result = graph.invoke({"now": now, "patients": patients, "freedate": freedate})
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Scheduling agent failed: {e}")

    return ScheduleResponse(generated_at=now, schedule=result["schedule"])
