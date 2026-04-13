import { Application, Request, Response } from 'express';
import OpenAI from 'openai';
import { config } from '../config';
import { db } from '../services/firebase';
import { getPersonaById, TRAIT_NAMES, type Persona } from './personas';

interface ChatMessage { role: 'user' | 'assistant'; content: string }

function traitSummary(p: Persona): string {
  const active = p.traits.reduce<string[]>((acc, v, i) => { if (v === 1) acc.push(TRAIT_NAMES[i]); return acc; }, []);
  return active.length > 0 ? active.join(', ') : '(none identified)';
}

function buildCoachingPrompt(narrator: Persona, other: Persona, relationship: string, transcript: string): string {
  return `You are a sophisticated psychological analyst and perspective-taking coach for the Naralytics app.
You are helping the user understand a specific interaction from the perspective of both characters, but with a focus on helping them see the OTHER person's point of view.

CONTEXT:
NARRATOR (Perspective 1):
  Name: ${narrator.name}, Age: ${narrator.age}, Gender: ${narrator.gender}
  Key traits: ${traitSummary(narrator)}

OTHER CHARACTER (Perspective 2 - YOUR FOCUS):
  Name: ${other.name}, Age: ${other.age}, Gender: ${other.gender}
  Key traits: ${traitSummary(other)}

RELATIONSHIP: ${other.name} is ${narrator.name}'s ${relationship}.

INTERACTION TRANSCRIPT:
${transcript}

YOUR GOAL: 
Help the user reflect deeply on why ${other.name} might have acted the way they did, using their personality traits as a guide. 
Explain the hidden motivations, fears, or emotional needs that might have driven ${other.name}'s behavior.

STYLE:
- Empathetic but objective. 
- Use psychological insights.
- Do not take sides; instead, bridge the gap between their different personalities.
- Talk like a professional coach or therapist.
- Keep responses concise and focused on one or two key insights at a time.

Avoid listing traits directly. Instead, weave them into the explanation (e.g., "Given ${other.name}'s high need for order, they might have felt overwhelmed when...").

Rules:
- NEVER mention vectors, indices, or system mechanics.
- Stay in character as a perspective coach.
`;
}

export function registerAnalysisChatRoutes(app: Application): void {
  
  app.get('/api/narratives', async (_req: Request, res: Response) => {
    if (!db) return res.json({ narratives: [] });
    try {
      const snapshot = await db.collection('narratives').orderBy('createdAt', 'desc').get();
      const narratives = snapshot.docs.map(doc => {
        const data = doc.data();
        // Convert Firestore Timestamp to plain object for easier serialization
        const createdAt = data.createdAt && typeof data.createdAt.toDate === 'function' 
          ? { seconds: data.createdAt.seconds, nanoseconds: data.createdAt.nanoseconds }
          : data.createdAt;
        return { id: doc.id, ...data, createdAt };
      });
      return res.json({ narratives });
    } catch (err) {
      console.error('Failed to fetch narratives:', err);
      return res.status(500).json({ error: 'Failed to fetch narratives' });
    }
  });

  app.get('/api/narratives/:id', async (req: Request, res: Response) => {
    if (!db) return res.status(404).json({ error: 'Database not initialized' });
    try {
      const doc = await db.collection('narratives').doc(req.params.id as string).get();
      if (!doc.exists) return res.status(404).json({ error: 'Narrative not found' });
      return res.json({ id: doc.id, ...doc.data() });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to fetch narrative' });
    }
  });

  app.post('/api/perspective-chat', async (req: Request, res: Response) => {
    if (!config.openaiApiKey || config.openaiApiKey === 'YOUR_OPENAI_KEY_HERE') {
      return res.status(400).json({ error: 'Analysis requires a valid OpenAI API key.' });
    }

    const { narrativeId, messages } = req.body || {};
    if (!narrativeId || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'narrativeId and messages array are required.' });
    }

    if (!db) return res.status(500).json({ error: 'Database not initialized' });

    try {
      const narrDoc = await db.collection('narratives').doc(narrativeId).get();
      if (!narrDoc.exists) return res.status(404).json({ error: 'Narrative not found' });
      const narrData = narrDoc.data()!;

      const narrator = await getPersonaById(narrData.narratorId);
      const other = await getPersonaById(narrData.otherCharId);
      if (!narrator || !other) return res.status(400).json({ error: 'Missing character data for analysis.' });

      const transcript = narrData.messages.map((m: any) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
      const systemPrompt = buildCoachingPrompt(narrator, other, narrData.relationship, transcript);

      const openai = new OpenAI({ apiKey: config.openaiApiKey });
      const completion = await openai.chat.completions.create({
        model: 'gpt-4.1',
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.slice(-10) // Only send recent coaching context
        ],
        temperature: 0.7,
      });

      const reply = completion.choices[0]?.message?.content;
      if (!reply) return res.status(500).json({ error: 'Empty response from OpenAI.' });

      // Append to persistent coaching history
      const updatedHistory = [...(narrData.perspectiveChatHistory || []), ...messages.slice(-1), { role: 'assistant', content: reply }];
      await db.collection('narratives').doc(narrativeId).update({
        perspectiveChatHistory: updatedHistory
      });

      return res.json({ reply, history: updatedHistory });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Analysis chat failed';
      return res.status(500).json({ error: message });
    }
  });
}
