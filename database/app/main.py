"""
Naralytics — FastAPI Application

Exposes REST endpoints for creating and retrieving personas and narratives.
All data is stored in Firebase Firestore.
"""

from datetime import datetime
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.services import persona_service, narrative_service

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Naralytics API",
    description="Character persona & narrative generation backend (mock LLM).",
    version="1.0.0",
)


# ---------------------------------------------------------------------------
# Request / Response Models
# ---------------------------------------------------------------------------

class PersonaCreateRequest(BaseModel):
    """Request body for creating a new persona."""
    userId: str
    name: str
    age: int
    gender: str
    imageUrl: str = ""
    traitResponses: dict[str, str] = Field(
        ...,
        description="Mapping of question text → free-text answer used to derive traits.",
        examples=[{
            "Do you prefer logic over emotion?": "Yes, always",
            "Are you adventurous?": "Sometimes",
        }],
    )


class NarrativeCreateRequest(BaseModel):
    """Request body for creating a new narrative."""
    userId: str
    characterAId: str
    characterBId: str
    perspective: str = "third-person"
    relationship: str = "friends"
    emotions: list[str] = ["neutral"]
    flowType: str = "dialogue"


# ---------------------------------------------------------------------------
# Utility — serialise Firestore timestamps for JSON responses
# ---------------------------------------------------------------------------

def _serialise(doc: dict[str, Any]) -> dict[str, Any]:
    """Convert datetime objects to ISO-8601 strings for JSON output."""
    out: dict[str, Any] = {}
    for key, value in doc.items():
        if isinstance(value, datetime):
            out[key] = value.isoformat()
        else:
            out[key] = value
    return out


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.post("/personas", summary="Create a persona")
def create_persona(req: PersonaCreateRequest) -> dict[str, Any]:
    """
    Create a new persona.

    The mock LLM derives a 31-length binary trait array from the supplied
    natural-language traitResponses.
    """
    try:
        persona = persona_service.create_persona(
            user_id=req.userId,
            name=req.name,
            age=req.age,
            gender=req.gender,
            image_url=req.imageUrl,
            trait_responses=req.traitResponses,
        )
        return _serialise(persona)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/personas/{user_id}", summary="Get personas for a user")
def get_personas(user_id: str) -> list[dict[str, Any]]:
    """Return all personas belonging to the given userId."""
    try:
        personas = persona_service.get_personas_by_user(user_id)
        return [_serialise(p) for p in personas]
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/narratives", summary="Create a narrative")
def create_narrative(req: NarrativeCreateRequest) -> dict[str, Any]:
    """
    Generate a narrative between two personas.

    Fetches both personas from Firestore, generates a mock prediction array,
    raw stitched dialogue, and a refined narrative.
    """
    try:
        narrative = narrative_service.create_narrative(
            user_id=req.userId,
            character_a_id=req.characterAId,
            character_b_id=req.characterBId,
            perspective=req.perspective,
            relationship=req.relationship,
            emotions=req.emotions,
            flow_type=req.flowType,
        )
        return _serialise(narrative)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/narratives/{user_id}", summary="Get narratives for a user")
def get_narratives(user_id: str) -> list[dict[str, Any]]:
    """Return all narratives belonging to the given userId."""
    try:
        narratives = narrative_service.get_narratives_by_user(user_id)
        return [_serialise(n) for n in narratives]
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------

@app.get("/", summary="Health check")
def root() -> dict[str, str]:
    """Simple health-check endpoint."""
    return {"status": "ok", "app": "Naralytics API"}
