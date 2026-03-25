# Naralytics Backend

A FastAPI backend for character persona creation and narrative generation, backed by Firebase Firestore with a mock LLM service.

## Project Structure

```
firebase/
├── serviceAccountKey.json   ← YOU must add this (see below)
├── requirements.txt
├── seed.py                  ← Demo / seed script
└── app/
    ├── __init__.py
    ├── main.py              ← FastAPI endpoints
    ├── firebase.py          ← Firebase Admin SDK init
    └── services/
        ├── __init__.py
        ├── mock_llm.py          ← Deterministic mock LLM
        ├── persona_service.py   ← Persona CRUD
        └── narrative_service.py ← Narrative CRUD
```

## Prerequisites

- **Python 3.10+**
- A **Firebase project** with Firestore enabled

## Setup

### 1. Firebase Service Account Key

1. Go to [Firebase Console](https://console.firebase.google.com/) → your project → **Project Settings** → **Service Accounts**.
2. Click **Generate New Private Key**.
3. Save the downloaded file as **`serviceAccountKey.json`** in the project root (`firebase/` directory).

### 2. Install Dependencies

```bash
cd /Users/syna/Desktop/College/CSE485/firebase
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

### 3. Start the Server

```bash
uvicorn app.main:app --reload --port 8000
```

The API will be available at `http://localhost:8000`. Interactive docs at `http://localhost:8000/docs`.

### 4. Run the Seed Script (Optional)

```bash
python seed.py
```

Creates 2 personas + 1 narrative and prints the results from Firestore.

---

## API Endpoints

### Health Check

```bash
curl http://localhost:8000/
```

### Create a Persona

```bash
curl -X POST http://localhost:8000/personas \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user1",
    "name": "Alice",
    "age": 28,
    "gender": "Female",
    "imageUrl": "https://example.com/alice.png",
    "traitResponses": {
      "Do you prefer logic over emotion?": "Yes, always",
      "Are you adventurous?": "Sometimes"
    }
  }'
```

### Get Personas for a User

```bash
curl http://localhost:8000/personas/user1
```

### Create a Narrative

> Replace `<ID_A>` and `<ID_B>` with actual persona document IDs from the create step.

```bash
curl -X POST http://localhost:8000/narratives \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user1",
    "characterAId": "<ID_A>",
    "characterBId": "<ID_B>",
    "perspective": "third-person",
    "relationship": "friends",
    "emotions": ["happy", "curious"],
    "flowType": "dialogue"
  }'
```

### Get Narratives for a User

```bash
curl http://localhost:8000/narratives/user1
```

---

## Mock LLM Details

| Function | Input | Output |
|---|---|---|
| `generate_traits` | `dict[question → answer]` | `list[int]` — 31 values of 0 or 1 (SHA-256 based) |
| `generate_narrative` | two personas + context | `(raw_stitched_text, final_narrative)` |
| `generate_prediction` | two personas | `list[float]` — 5 scores in [0, 1] |

All outputs are **deterministic** — the same inputs always produce the same outputs.
