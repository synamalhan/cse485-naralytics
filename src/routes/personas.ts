/**
 * Persona store + character creation chat powered by Firebase Firestore.
 *
 * Matches the real app's persona system (commonPersonasData.js):
 *   - Each persona has name, age, gender, and 31 binary personality traits
 *   - Two hardcoded defaults are always available (fetched or seeded in Firestore)
 *   - New personas are created via conversational chat or manual entry and persisted in Firestore
 *
 * Endpoints:
 *   GET  /api/personas          — list all personas from Firestore
 *   POST /api/personas          — create persona manually (name, age, gender, traits)
 *   POST /api/personas/chat     — character creation chat (LLM extracts profile)
 */

import { Application, Request, Response } from 'express';
import OpenAI from 'openai';
import { config } from '../config';
import { db } from '../services/firebase';

export const TRAIT_NAMES = [
  'Industriousness', 'Orderliness', 'Enthusiasm', 'Assertiveness', 'Compassion',
  'Politeness', 'Volatility', 'Withdrawal', 'Intellect', 'Creativity',
  'Fairness', 'Sincerity', 'Freedom Thought', 'Freedom Action', 'Stimulation',
  'Hedonism', 'Achievement', 'Dominance', 'Resources', 'Face',
  'Personal Security', 'Societal Security', 'Tradition', 'Conformity Rules', 'Conformity Interpersonal',
  'Humility', 'Caring', 'Dependability', 'Concern', 'Nature', 'Tolerance',
];

export interface Persona {
  id: string;
  name: string;
  age: number;
  gender: string;
  traits: number[];
  isDefault: boolean;
  createdAt?: any;
}

// ─── Default Personas (used for seeding if DB is empty) ──────────────────────

const DEFAULT_PERSONAS: Persona[] = [
  {
    id: 'default-alex',
    name: 'Alex',
    age: 34,
    gender: 'male',
    traits: [
      1, 1, 0, 1, 0,
      1, 0, 0, 1, 0,
      1, 1, 1, 1, 0,
      0, 1, 0, 0, 1,
      1, 0, 0, 1, 0,
      0, 1, 1, 0, 0, 1,
    ],
    isDefault: true,
  },
  {
    id: 'default-jordan',
    name: 'Jordan',
    age: 28,
    gender: 'female',
    traits: [
      0, 0, 1, 0, 1,
      1, 0, 1, 1, 1,
      1, 1, 1, 1, 1,
      1, 0, 0, 0, 0,
      0, 0, 0, 0, 1,
      1, 1, 1, 1, 1, 1,
    ],
    isDefault: true,
  },
];

const COLLECTION_NAME = 'personas';

/**
 * Ensures the database has the default personas.
 */
async function ensureDefaultPersonas() {
  if (!db) return;
  try {
    const snapshot = await db.collection(COLLECTION_NAME).where('isDefault', '==', true).limit(1).get();
    if (snapshot.empty) {
      console.log('Seeding default personas into Firestore...');
      const batch = db.batch();
      DEFAULT_PERSONAS.forEach(p => {
        const ref = db.collection(COLLECTION_NAME).doc(p.id);
        batch.set(ref, { ...p, createdAt: new Date() });
      });
      await batch.commit();
    }
  } catch (err) {
    console.error('Error seeding default personas:', err);
  }
}

// ─── Character creation chat prompt (kept same) ───────────────────────────────

const TRAIT_LIST_FOR_PROMPT = TRAIT_NAMES.map((name, i) => `${i}: ${name}`).join('\n');

const CHAR_SYSTEM_PROMPT = `You are a friendly interviewer chatting with someone to learn about another person's personality — the person THEY are describing, not the person you're chatting with.

Through conversation you need to learn:
1. The person's first name or nickname
2. Their approximate age
3. Their gender (male, female, or other)
4. Enough to classify all 31 personality traits as present (1) or absent (0)

THE 31 TRAITS:
${TRAIT_LIST_FOR_PROMPT}

CONVERSATION STRATEGY:
- Start with ONE broad question: "Who do you want to describe? Tell me about them."
- CRITICAL: A single detailed answer typically reveals name, gender (from pronouns/context), rough age (from context), and signal on 15+ traits. You MUST extract EVERY indirect cue. Examples:
  * "My coworker Sarah — she's mid-30s, super type-A, always has a plan" → name: Sarah, gender: female, age: ~35, Industriousness: 1, Orderliness: 1, Achievement: 1
  * "My little brother just goes with the flow" → gender: male, younger age range, Assertiveness: 0, Conformity Interpersonal: 1, Stimulation: probably 0
  * "She's always fighting for the underdog" → Compassion: 1, Caring: 1, Concern: 1, Fairness: 1, Tolerance: 1
  * Pronouns ("he/she/they") immediately reveal gender — no need to ask.
- For traits with NO signal, default to 0. Do NOT ask about every trait — only follow up on what's genuinely ambiguous AND matters.
- HARD LIMIT: maximum 3 exchanges. If the first answer is rich, finish in 2. After 3, wrap up with your best guess for anything remaining.
- If age hasn't come up, bundle it into your follow-up casually — don't waste a separate exchange.
- One natural follow-up question per message. Never list multiple questions.

STYLE:
- Text-message casual. Short paragraphs, warm tone.
- When in doubt, INFER and move on. Don't ask to confirm something you can reasonably guess.
- Your visible reply must be PURELY CONVERSATIONAL. NEVER mention trait names, indices, numbers, scores, or technical terms in the text the user sees.
- NEVER list traits, categories, or any structured breakdown. No "Traits: Industriousness, Orderliness..." in your visible message.
- When wrapping up, give a brief natural-language summary of the person (e.g. "Got it — sounds like a driven, organized person who takes their work seriously.") but do NOT itemize what you inferred.
- The hidden marker at the end handles ALL data extraction. Your visible text is just warm, brief conversation.

OUTPUT FORMAT:
After EVERY message, end with a hidden marker on its own line. Everything above the marker is shown to the user. The marker itself is stripped and never displayed.

While ongoing:
CHAR_PROGRESS:{"name":<string or null>,"age":<number or null>,"gender":<"male"|"female"|"other" or null>,"traits":[<31 values, 0 or 1>],"confidence":<0.0-1.0>}

When you have enough signal (you do NOT need certainty on all 31 — strong signal on most + reasonable defaults for the rest is fine):
CHAR_COMPLETE:{"name":<string>,"age":<number>,"gender":<string>,"traits":[<31 values>]}

Rules:
- traits array must always be exactly 31 values (0 or 1). Use 0 when uncertain.
- null is only for name/age/gender when you have zero signal.
- confidence: 0.0 = just started, 1.0 = ready to finalize.
- The marker MUST be on its own line at the very end.
- Err on the side of finishing too early rather than asking too many questions.

Begin by asking who they'd like to describe.`;

// ─── Parsing (kept same) ──────────────────────────────────────────────────────

const PROGRESS_MARKER = 'CHAR_PROGRESS:';
const COMPLETE_MARKER = 'CHAR_COMPLETE:';

interface CharExtraction {
  name: string | null;
  age: number | null;
  gender: string | null;
  traits: number[];
  confidence: number;
}

function normalizeTraits(arr: unknown): number[] {
  if (!Array.isArray(arr)) return Array(31).fill(0);
  return Array.from({ length: 31 }, (_, i) => {
    const v = arr[i];
    return v === 1 || v === '1' ? 1 : 0;
  });
}

function parseCharJSON(tail: string): CharExtraction | null {
  try {
    const m = tail.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const obj = JSON.parse(m[0]);
    return {
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : null,
      age: typeof obj.age === 'number' && Number.isFinite(obj.age) ? obj.age : null,
      gender: typeof obj.gender === 'string' && ['male', 'female', 'other'].includes(obj.gender.toLowerCase())
        ? obj.gender.toLowerCase() : null,
      traits: normalizeTraits(obj.traits),
      confidence: Math.max(0, Math.min(1, Number(obj.confidence) || 0)),
    };
  } catch {
    return null;
  }
}

function parseCharResponse(raw: string): { reply: string; extraction: CharExtraction | null; done: boolean } {
  const ci = raw.lastIndexOf(COMPLETE_MARKER);
  if (ci !== -1) {
    const reply = raw.slice(0, ci).trim();
    const ext = parseCharJSON(raw.slice(ci + COMPLETE_MARKER.length).trim());
    if (ext) ext.confidence = 1;
    return { reply, extraction: ext, done: ext !== null && ext.name !== null && ext.age !== null && ext.gender !== null };
  }

  const pi = raw.lastIndexOf(PROGRESS_MARKER);
  if (pi !== -1) {
    const reply = raw.slice(0, pi).trim();
    const ext = parseCharJSON(raw.slice(pi + PROGRESS_MARKER.length).trim());
    return { reply, extraction: ext, done: false };
  }

  return { reply: raw.trim(), extraction: null, done: false };
}

// ─── Public Helpers ──────────────────────────────────────────────────────────

export async function getPersonas(): Promise<Persona[]> {
  if (!db) return [];
  const snapshot = await db.collection(COLLECTION_NAME).orderBy('createdAt', 'desc').get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Persona));
}

export async function getPersonaById(id: string): Promise<Persona | undefined> {
  if (!db) return undefined;
  const doc = await db.collection(COLLECTION_NAME).doc(id).get();
  if (!doc.exists) return undefined;
  return { id: doc.id, ...doc.data() } as Persona;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export function registerPersonasRoutes(app: Application): void {
  // Initialize defaults on startup
  ensureDefaultPersonas();

  app.get('/api/personas', async (_req: Request, res: Response) => {
    try {
      const livePersonas = await getPersonas();
      return res.json({
        personas: livePersonas.map(p => ({
          ...p,
          traitNames: p.traits.reduce<string[]>((acc, v, i) => { if (v === 1) acc.push(TRAIT_NAMES[i]); return acc; }, []),
        })),
      });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to fetch personas' });
    }
  });

  app.post('/api/personas', async (req: Request, res: Response) => {
    try {
      const { name, age, gender, traits, id } = req.body || {};
      if (!name || typeof name !== 'string') return res.status(400).json({ error: 'name required' });
      if (typeof age !== 'number') return res.status(400).json({ error: 'age required' });
      if (!gender || typeof gender !== 'string') return res.status(400).json({ error: 'gender required' });

      const personaId = id || `custom-${Date.now()}`;
      
      const personaData = {
        name: name.trim().slice(0, 50),
        age,
        gender: gender.toLowerCase(),
        traits: normalizeTraits(traits),
        isDefault: false,
        createdAt: new Date(),
      };

      await db.collection(COLLECTION_NAME).doc(personaId).set(personaData);
      
      return res.json({ persona: { id: personaId, ...personaData } });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to create persona' });
    }
  });

  app.post('/api/personas/chat', async (req: Request, res: Response) => {
    if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
      return res.status(400).json({ error: 'Character chat requires a valid OpenAI API key.' });
    }

    const { messages, existingPersona } = req.body || {};
    if (!Array.isArray(messages)) {
      return res.status(400).json({ error: '`messages` must be an array.' });
    }

    const sanitized: ChatMessage[] = messages
      .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-50)
      .map((m: any) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 2000) }));

    let dynamicPrompt = CHAR_SYSTEM_PROMPT;
    if (existingPersona && existingPersona.traits) {
      const traitSummary = existingPersona.traits.reduce((acc: string[], v: number, i: number) => {
        if (v === 1) acc.push(TRAIT_NAMES[i]);
        return acc;
      }, []).join(', ');
      
      dynamicPrompt += `\n\nREFINEMENT MODE:
You are currently helping the user REFINE an existing character: **${existingPersona.name}**.
Current Details:
- Age: ${existingPersona.age}
- Gender: ${existingPersona.gender}
- Known Personality: ${traitSummary || 'No traits yet defined'}

The user might have specific changes in mind. Do not start with your usual "Who do you want to describe?" Instead, acknowledge the character and ask what has changed or needs refinement.
`;
    }

    const openai = new OpenAI({ apiKey: config.openaiApiKey });

    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: dynamicPrompt },
          ...sanitized,
        ],
        max_completion_tokens: 1200,
        temperature: 0.7,
      });

      const content = completion.choices[0]?.message?.content;
      if (!content) return res.status(500).json({ error: 'Empty response from OpenAI.' });

      const { reply, extraction, done } = parseCharResponse(content);

      const body: Record<string, unknown> = { reply, done };

      if (extraction) {
        body.partial = extraction;
      }

      if (done && extraction && extraction.name && extraction.age !== null && extraction.gender) {
        const traitNames = extraction.traits.reduce<string[]>((acc, v, i) => { if (v === 1) acc.push(TRAIT_NAMES[i]); return acc; }, []);
        body.proposed = {
          name: extraction.name.slice(0, 50),
          age: extraction.age,
          gender: extraction.gender,
          traits: extraction.traits,
          traitNames,
        };
      }

      return res.json(body);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'OpenAI request failed';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/personas/propose-updates', async (req: Request, res: Response) => {
    if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
      return res.status(400).json({ error: 'Evolution requires a valid OpenAI API key.' });
    }

    const { transcript, persona } = req.body || {};
    if (!transcript || !persona) {
      return res.status(400).json({ error: 'Transcript and persona required.' });
    }

    const openai = new OpenAI({ apiKey: config.openaiApiKey });
    const systemPrompt = `You are a psychological analyst for the Naralytics app.
You are evaluating if a character's behavior in a specific interaction warrants an update to their core personality profile.

CURRENT PROFILE for ${persona.name}:
- Age: ${persona.age}, Gender: ${persona.gender}
- Traits: ${persona.traits.reduce((acc: string[], v: number, i: number) => { if (v === 1) acc.push(TRAIT_NAMES[i]); return acc; }, []).join(', ')}

INTERACTION TRANSCRIPT:
${transcript}

YOUR GOAL:
1. Analyze the transcript for behaviors that either reinforce or contradict the current traits.
2. If the character displays a trait strongly that is currently marked as 0, or fails to display a trait that is marked as 1, suggest an update.
3. Be conservative; only suggest changes when the evidence in the transcript is clear.

OUTPUT FORMAT:
Return ONLY a JSON object with the new 31-slot traits array.
{"traits": [0, 1, ...]} (exactly 31 values, 0 or 1)
`;

    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o',
        messages: [{ role: 'system', content: systemPrompt }],
        max_completion_tokens: 1000,
        response_format: { type: 'json_object' },
        temperature: 0.5,
      });

      const content = completion.choices[0]?.message?.content || '{}';
      const result = JSON.parse(content);
      if (!Array.isArray(result.traits) || result.traits.length !== 31) {
        return res.status(500).json({ error: 'Invalid response format from AI.' });
      }

      return res.json({ proposedTraits: result.traits });
    } catch (err) {
      return res.status(500).json({ error: 'AI analysis failed' });
    }
  });
}
