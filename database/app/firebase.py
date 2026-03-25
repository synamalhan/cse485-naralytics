"""
Firebase initialization module.

Initializes the Firebase Admin SDK using the serviceAccountKey.json file
located in the project root directory, and exposes a Firestore client.
"""

import os
import firebase_admin
from firebase_admin import credentials, firestore

# Possible paths for the service account key file
_ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_PATHS_TO_CHECK = [
    os.path.join(_ROOT_DIR, "serviceAccountKey.json"),
    os.path.join(_ROOT_DIR, "app", "serviceAccountKey.json"),
]

_SERVICE_ACCOUNT_PATH = None
for path in _PATHS_TO_CHECK:
    if os.path.exists(path):
        _SERVICE_ACCOUNT_PATH = path
        break

# Initialize Firebase Admin SDK (only once)
if not firebase_admin._apps:
    if not _SERVICE_ACCOUNT_PATH:
        raise FileNotFoundError(
            f"Firebase service account key not found. Checked: {', '.join(_PATHS_TO_CHECK)}\n"
            "Download it from Firebase Console → Project Settings → Service Accounts → "
            "Generate New Private Key, and save it as 'serviceAccountKey.json' in the project root or 'app' folder."
        )
    cred = credentials.Certificate(_SERVICE_ACCOUNT_PATH)
    firebase_admin.initialize_app(cred)


def get_db() -> firestore.firestore.Client:
    """Return the Firestore client instance."""
    return firestore.client()
