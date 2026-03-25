"""
Persona Service — Firestore CRUD operations for the personas collection.
"""

from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from app.firebase import get_db
from app.services.mock_llm import generate_traits


def create_persona(
    user_id: str,
    name: str,
    age: int,
    gender: str,
    image_url: str,
    trait_responses: dict[str, str],
) -> dict[str, Any]:
    """
    Create a new persona document in Firestore.

    Steps:
      1. Call the mock LLM to derive a 31-length binary trait array.
      2. Build the document payload with timestamps.
      3. Write to the 'personas' collection.
      4. Return the created document (including its generated ID).
    """
    print(f"[PersonaService] Creating new persona for userId='{user_id}' (Name: {name})...")
    db = get_db()

    # Generate traits from natural-language responses via mock LLM
    traits: list[int] = generate_traits(trait_responses)

    now = datetime.now(timezone.utc)

    doc_data: dict[str, Any] = {
        "userId": user_id,
        "name": name,
        "age": age,
        "gender": gender,
        "imageUrl": image_url,
        "traits": traits,
        "traitResponses": trait_responses,
        "createdAt": now,
        "updatedAt": now,
    }

    # Write to Firestore — auto-generate document ID
    print(f"[PersonaService] Storing to Firestore collection 'personas'...")
    _, doc_ref = db.collection("personas").add(doc_data)
    print(f"[PersonaService] SUCCESS: Created document with ID '{doc_ref.id}'.")

    # Return the stored data plus the generated document ID
    return {"id": doc_ref.id, **doc_data}


def get_personas_by_user(user_id: str) -> list[dict[str, Any]]:
    """
    Retrieve all persona documents for a given user from Firestore.

    Args:
        user_id: The userId to filter on.

    Returns:
        A list of persona dicts, each including its document ID.
    """
    db = get_db()
    query = (
        db.collection("personas")
        .where(filter=FieldFilter("userId", "==", user_id))
        .stream()
    )

    personas: list[dict[str, Any]] = []
    for doc in query:
        data = doc.to_dict()
        data["id"] = doc.id
        personas.append(data)

    return personas


def get_persona_by_id(persona_id: str) -> dict[str, Any] | None:
    """
    Retrieve a single persona document by its Firestore document ID.

    Returns:
        The persona dict (with 'id'), or None if not found.
    """
    db = get_db()
    doc = db.collection("personas").document(persona_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict()
    data["id"] = doc.id
    return data
