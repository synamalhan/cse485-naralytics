"""
Mock LLM Service for Naralytics.

Provides deterministic replacements for real LLM calls:
  - Trait generation from natural-language answers (31-length binary array)
  - Narrative generation (stitched dialogue + refined narrative)
  - Prediction array generation
"""

import hashlib
from typing import Any


# ---------------------------------------------------------------------------
# Trait Generation
# ---------------------------------------------------------------------------

def generate_traits(trait_responses: dict[str, str]) -> list[int]:
    """
    Convert natural-language trait responses into a deterministic
    31-length binary (0/1) array.

    Algorithm:
      1. Concatenate all question-answer pairs into a single string.
      2. SHA-256 hash the string to get a deterministic digest.
      3. Convert the first 31 bits of the hash into 0/1 values.

    Args:
        trait_responses: Mapping of question text → free-text answer.

    Returns:
        A list of exactly 31 integers, each 0 or 1.
    """
    print(f"[MockLLM] Analyzing {len(trait_responses)} responses to derive traits...")
    # Build a deterministic canonical string from sorted keys
    canonical = "|".join(
        f"{k.strip().lower()}={v.strip().lower()}"
        for k, v in sorted(trait_responses.items())
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    # Convert first 8 hex chars (32 bits) → take first 31 bits
    bits = bin(int(digest[:8], 16))[2:].zfill(32)  # 32 binary digits
    traits = [int(b) for b in bits[:31]]
    print(f"[MockLLM] Generated 31-bit trait array: {traits[:5]}...")
    return traits


# ---------------------------------------------------------------------------
# Narrative Generation
# ---------------------------------------------------------------------------

def generate_narrative(
    persona_a: dict[str, Any],
    persona_b: dict[str, Any],
    perspective: str,
    relationship: str,
    emotions: list[str],
    flow_type: str,
) -> tuple[str, str]:
    """
    Generate a mock narrative between two personas.

    Returns:
        A tuple of (raw_stitched_text, final_narrative).
        - raw_stitched_text: A simple dialogue-style text.
        - final_narrative: A "refined" version of the stitched text.
    """
    name_a: str = persona_a.get("name", "Character A")
    name_b: str = persona_b.get("name", "Character B")
    age_a: int = persona_a.get("age", 0)
    age_b: int = persona_b.get("age", 0)
    gender_a: str = persona_a.get("gender", "unknown")
    gender_b: str = persona_b.get("gender", "unknown")

    print(f"[MockLLM] Generating narrative between '{name_a}' and '{name_b}'...")
    print(f"[MockLLM] Context: relationship={relationship}, emotions={emotions}")
    
    emotion_str = ", ".join(emotions) if emotions else "neutral"

    # --- Raw stitched dialogue ---
    raw_stitched_text = (
        f"[Scene: {name_a} and {name_b} meet as {relationship}. "
        f"The mood is {emotion_str}. Flow: {flow_type}.]\n\n"
        f"{name_a}: Hey {name_b}, it's been a while. "
        f"I've been feeling quite {emotions[0] if emotions else 'calm'} lately.\n\n"
        f"{name_b}: I know what you mean, {name_a}. "
        f"Being {relationship} means we can talk about these things.\n\n"
        f"{name_a}: That's true. At {age_a}, I've learned that "
        f"emotions like {emotion_str} are part of life.\n\n"
        f"{name_b}: Absolutely. I'm {age_b} and I feel the same way. "
        f"Let's navigate this together.\n\n"
        f"[End of dialogue]"
    )

    # --- Refined narrative (mock LLM "refinement") ---
    pronoun_a = "he" if gender_a.lower() in ("male", "m") else (
        "she" if gender_a.lower() in ("female", "f") else "they"
    )
    pronoun_b = "he" if gender_b.lower() in ("male", "m") else (
        "she" if gender_b.lower() in ("female", "f") else "they"
    )

    if perspective.lower() == "first-person":
        narrator = name_a
        final_narrative = (
            f"I, {narrator}, sat across from {name_b}, my {relationship}. "
            f"The air between us carried a sense of {emotion_str}. "
            f"At {age_a}, I had come to understand that such feelings are "
            f"an inevitable part of life. {name_b}, at {age_b}, seemed to "
            f"feel the same way. We spoke openly, as {relationship} do, "
            f"finding comfort in each other's honesty. "
            f"By the end of our conversation, we both felt a renewed sense of connection."
        )
    else:
        final_narrative = (
            f"{name_a} and {name_b}, {relationship} for as long as anyone could remember, "
            f"found themselves in conversation one quiet afternoon. "
            f"The mood was {emotion_str}. "
            f"{name_a}, a {age_a}-year-old {gender_a.lower()}, spoke first — "
            f"{pronoun_a} had been carrying these feelings for a while. "
            f"{name_b}, {age_b} and equally thoughtful, listened intently. "
            f"As {relationship}, {pronoun_b} understood without needing much explanation. "
            f"Together, they found clarity and a path forward."
        )

    return raw_stitched_text, final_narrative


# ---------------------------------------------------------------------------
# Prediction Generation
# ---------------------------------------------------------------------------

def generate_prediction(
    persona_a: dict[str, Any],
    persona_b: dict[str, Any],
) -> list[float]:
    """
    Generate a deterministic mock prediction array for two personas.

    The prediction is a list of 5 float values between 0 and 1,
    derived from the hash of both personas' names.

    Returns:
        A list of 5 floats (mock compatibility / interaction scores).
    """
    combined = f"{persona_a.get('name', '')}:{persona_b.get('name', '')}".lower()
    digest = hashlib.sha256(combined.encode("utf-8")).hexdigest()

    # Take 5 two-hex-char segments and normalize to [0, 1]
    prediction: list[float] = []
    for i in range(5):
        segment = digest[i * 2 : i * 2 + 2]
        value = int(segment, 16) / 255.0
        prediction.append(round(value, 4))

    return prediction
