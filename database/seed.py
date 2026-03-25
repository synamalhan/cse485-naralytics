#!/usr/bin/env python3
"""
Seed script for Naralytics.

Creates 2 sample personas and 1 narrative between them, then prints
the results retrieved from Firestore.

Usage:
    python seed.py
"""

import json
from datetime import datetime
from typing import Any

from app.services.persona_service import create_persona, get_personas_by_user
from app.services.narrative_service import create_narrative, get_narratives_by_user


# ---------------------------------------------------------------------------
# JSON serialisation helper (handles datetime objects)
# ---------------------------------------------------------------------------

def _to_json(obj: Any) -> str:
    """Convert a dict (possibly containing datetimes) to a pretty JSON string."""

    def _default(o: Any) -> str:
        if isinstance(o, datetime):
            return o.isoformat()
        raise TypeError(f"Object of type {type(o)} is not JSON serializable")

    return json.dumps(obj, indent=2, default=_default)


# ---------------------------------------------------------------------------
# Seed data
# ---------------------------------------------------------------------------

USER_ID = "demo_user_001"

PERSONAS = [
    {
        "user_id": USER_ID,
        "name": "Alice Chen",
        "age": 28,
        "gender": "Female",
        "image_url": "https://example.com/images/alice.png",
        "trait_responses": {
            "Do you prefer logic over emotion?": "I tend to rely on logic, but emotions matter too.",
            "Are you adventurous?": "Very much so — I love exploring new places.",
            "How do you handle conflict?": "I try to mediate and find middle ground.",
        },
    },
    {
        "user_id": USER_ID,
        "name": "Marcus Rivera",
        "age": 34,
        "gender": "Male",
        "image_url": "https://example.com/images/marcus.png",
        "trait_responses": {
            "Do you prefer logic over emotion?": "Emotion drives most of my decisions.",
            "Are you adventurous?": "Not really — I prefer routine and stability.",
            "How do you handle conflict?": "I tend to avoid it if I can.",
        },
    },
    {
        "user_id": USER_ID,
        "name": "Elena Voss",
        "age": 42,
        "gender": "Female",
        "image_url": "https://example.com/images/elena.png",
        "trait_responses": {
            "Do you prefer logic over emotion?": "Life is a balance of both.",
            "Are you adventurous?": "I've travelled the world twice.",
            "How do you handle conflict?": "Direct and honest communication.",
        },
    },
    {
        "user_id": USER_ID,
        "name": "Julian Thorne",
        "age": 22,
        "gender": "Non-binary",
        "image_url": "https://example.com/images/julian.png",
        "trait_responses": {
            "Do you prefer logic over emotion?": "Logic is my compass.",
            "How do you handle conflict?": "I usually analyze the situation first.",
            "Social habits?": "I enjoy deep conversations in small groups.",
        },
    },
    {
        "user_id": USER_ID,
        "name": "Sarah Jenkins",
        "age": 55,
        "gender": "Female",
        "image_url": "https://example.com/images/sarah.png",
        "trait_responses": {
            "Are you adventurous?": "I prefer gardening at home.",
            "How do you handle conflict?": "With patience and wisdom.",
            "Hobbies?": "Reading historical fiction.",
        },
    },
]

NARRATIVE_TEMPLATES = [
    {"relationship": "colleagues", "perspective": "third-person", "emotions": ["curious", "hopeful"], "flow_type": "dialogue"},
    {"relationship": "family", "perspective": "first-person", "emotions": ["nostalgic", "warm"], "flow_type": "scene"},
    {"relationship": "rivals", "perspective": "third-person", "emotions": ["tense", "competitive"], "flow_type": "dialogue"},
    {"relationship": "mentors", "perspective": "third-person", "emotions": ["inspired", "respectful"], "flow_type": "scene"},
    {"relationship": "strangers", "perspective": "first-person", "emotions": ["awkward", "intriguing"], "flow_type": "dialogue"},
]


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    print("=" * 60)
    print("  NARALYTICS — Seed Script")
    print("=" * 60)

    # --- Create 5 Personas ---
    created_personas = []
    print(f"\n▶ Creating 5 Personas for user: {USER_ID}...")
    for p_data in PERSONAS:
        persona = create_persona(**p_data)
        created_personas.append(persona)
        print(f"  ✓ Created: {persona['name']} (ID: {persona['id']})")

    # --- Create 5 Narratives ---
    print(f"\n▶ Creating 5 Narratives for user: {USER_ID}...")
    for i in range(5):
        # Pair them up (0-1, 1-2, 2-3, 3-4, 4-0)
        pa = created_personas[i]
        pb = created_personas[(i + 1) % 5]
        template = NARRATIVE_TEMPLATES[i]

        narrative = create_narrative(
            user_id=USER_ID,
            character_a_id=pa["id"],
            character_b_id=pb["id"],
            **template
        )
        print(f"  ✓ Created Narrative: {pa['name']} & {pb['name']} ({template['relationship']})")

    # --- Retrieve & display summaries ---
    print("\n" + "=" * 60)
    print("  FIRESTORE SUMMARY")
    print("=" * 60)

    personas = get_personas_by_user(USER_ID)
    narratives = get_narratives_by_user(USER_ID)

    print(f"\nTotal Personas found: {len(personas)}")
    print(f"Total Narratives found: {len(narratives)}")

    print("\n✅ Seed complete. All tables updated with at least 5 entries.")


if __name__ == "__main__":
    main()
