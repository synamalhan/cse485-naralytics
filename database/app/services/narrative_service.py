"""
Narrative Service — Firestore CRUD operations for the narratives collection.
"""

from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from app.firebase import get_db
from app.services.mock_llm import generate_narrative, generate_prediction
from app.services.persona_service import get_persona_by_id


def create_narrative(
    user_id: str,
    character_a_id: str,
    character_b_id: str,
    perspective: str,
    relationship: str,
    emotions: list[str],
    flow_type: str,
) -> dict[str, Any]:
    """
    Create a new narrative document in Firestore.

    Steps:
      1. Fetch both persona documents from Firestore.
      2. Generate a mock prediction array.
      3. Generate raw stitched dialogue and a refined narrative via mock LLM.
      4. Write the narrative document to Firestore.
      5. Return the created document.

    Raises:
        ValueError: If either persona ID is not found.
    """
    print(f"[NarrativeService] Initiating narrative generation for userId='{user_id}'...")
    print(f"[NarrativeService] Characters: '{character_a_id}' AND '{character_b_id}'")
    # --- 1. Fetch personas ---
    persona_a = get_persona_by_id(character_a_id)
    if persona_a is None:
        raise ValueError(f"Persona with id '{character_a_id}' not found.")

    persona_b = get_persona_by_id(character_b_id)
    if persona_b is None:
        raise ValueError(f"Persona with id '{character_b_id}' not found.")

    # --- 2. Generate mock prediction ---
    print(f"[NarrativeService] Generating compatibility prediction scores...")
    prediction: list[float] = generate_prediction(persona_a, persona_b)

    # --- 3. Generate narrative texts ---
    raw_stitched_text, final_narrative = generate_narrative(
        persona_a=persona_a,
        persona_b=persona_b,
        perspective=perspective,
        relationship=relationship,
        emotions=emotions,
        flow_type=flow_type,
    )

    # --- 4. Build and store document ---
    print(f"[NarrativeService] Storing narrative to Firestore collection 'narratives'...")
    db = get_db()
    now = datetime.now(timezone.utc)

    doc_data: dict[str, Any] = {
        "userId": user_id,
        "characterAId": character_a_id,
        "characterBId": character_b_id,
        "perspective": perspective,
        "relationship": relationship,
        "emotions": emotions,
        "flowType": flow_type,
        "prediction": prediction,
        "rawStitchedText": raw_stitched_text,
        "finalNarrative": final_narrative,
        "createdAt": now,
    }

    _, doc_ref = db.collection("narratives").add(doc_data)
    print(f"[NarrativeService] SUCCESS: Narrative stored with ID '{doc_ref.id}'.")

    return {"id": doc_ref.id, **doc_data}


def get_narratives_by_user(user_id: str) -> list[dict[str, Any]]:
    """
    Retrieve all narrative documents for a given user from Firestore.

    Args:
        user_id: The userId to filter on.

    Returns:
        A list of narrative dicts, each including its document ID.
    """
    db = get_db()
    query = (
        db.collection("narratives")
        .where(filter=FieldFilter("userId", "==", user_id))
        .stream()
    )

    narratives: list[dict[str, Any]] = []
    for doc in query:
        data = doc.to_dict()
        data["id"] = doc.id
        narratives.append(data)

    return narratives
