import * as admin from 'firebase-admin';
import path from 'path';
import fs from 'fs';

let db: admin.firestore.Firestore;

/**
 * Initializes Firebase Admin SDK if not already initialized.
 * Uses serviceAccountKey.json in the project root.
 */
function initializeFirebase() {
  if (admin.apps.length > 0) {
    db = admin.firestore();
    return;
  }

  const serviceAccountPath = path.join(__dirname, '..', '..', 'serviceAccountKey.json');
  
  if (!fs.existsSync(serviceAccountPath)) {
    throw new Error(
      `Firebase service account key not found at ${serviceAccountPath}. ` +
      `Please ensure serviceAccountKey.json is in the project root.`
    );
  }

  const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });

  db = admin.firestore();
  console.log('Firebase initialized successfully');
}

try {
  initializeFirebase();
} catch (err) {
  console.error('Failed to initialize Firebase:', err);
}

export { db };
