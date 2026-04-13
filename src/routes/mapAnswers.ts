import { Application, Request, Response } from 'express';
import {
  buildTraitsVectorFromIds,
  buildClassifierVectorWithPlaceholders,
  CLASSIFIER_VECTOR_LAYOUT,
} from '../services/featureBuilder';
import { mapAnswersToTraitsWithLLM } from '../services/llmTraitMapper';
import { db } from '../services/firebase';

/**
 * Minimal meta questions that cover all 31 traits exactly once.
 * Each question targets a distinct subset; see docs/META-QUESTIONS-31-TRAITS.md.
 * Prompts steer users to give useful answers without overwhelming.
 */
export const META_QUESTIONS = [
  {
    id: 'work_discipline_ambition',
    prompt: 'How do they approach work and goals? For example: do they follow through on plans, stay organized, or care a lot about being successful?',
    traitIndices: [0, 1, 16],
  },
  {
    id: 'social_emotional_style',
    prompt: 'How do they act with other people and when things get stressful? Think about whether they\'re more outgoing or reserved, assertive or easygoing, and whether they stay calm or get anxious or frustrated.',
    traitIndices: [2, 3, 5, 6, 7],
  },
  {
    id: 'curiosity_creativity_openness',
    prompt: 'Do they like learning new things and trying new experiences? Or do they prefer comfort, routine, and keeping things familiar?',
    traitIndices: [8, 9, 14, 15],
  },
  {
    id: 'honesty_fairness_independence',
    prompt: 'How important are honesty and playing fair to them? Do they like to think for themselves and make their own decisions, or rely on others?',
    traitIndices: [10, 11, 12, 13],
  },
  {
    id: 'power_status_security_tradition',
    prompt: 'What matters to them when it comes to things like status, safety, tradition, or fitting in? You can mention one or two, or several. For example: reputation, following rules, authority, or stability.',
    traitIndices: [17, 18, 19, 20, 21, 22, 23, 24],
  },
  {
    id: 'care_for_others_and_world',
    prompt: 'How do they care about other people or the world? Think loyalty, helping those who struggle, the environment, or wanting people who are different to get along.',
    traitIndices: [4, 25, 26, 27, 28, 29, 30],
  },
];

interface AnswerPayload {
  questionId: string;
  answer: string;
}

const KEYWORD_TRAIT_MAP: Record<number, string[]> = {
  0: ['hard working', 'driven', 'ambitious', 'effort', 'follow through', 'plans'],
  1: ['organized', 'detail', 'schedule', 'orderly'],
  2: ['social', 'outgoing', 'extrovert', 'friends easily', 'likes people'],
  3: ['introvert', 'quiet', 'reserved', 'private', 'by themselves'],
  4: ['forgive', 'accepting', 'compassion', 'concern for others'],
  5: ['respect', 'reason', 'polite', 'flexible'],
  6: ['frustrated', 'temper', 'panics', 'stress', 'volatile'],
  7: ['calm', 'patient', 'rarely irritated'],
  8: ['worried', 'anxious', 'discouraged', 'withdrawal'],
  9: ['learns', 'abstract', 'theoretical', 'intellect', 'curious'],
  10: ['creative', 'imagination', 'unconventional', 'unique'],
  11: ['honest', 'fair', 'rules', 'equity'],
  12: ['flattery', 'pretends', 'sincerity', 'authentic'],
  13: ['freedom', 'think for themselves', 'own opinions'],
  14: ['independence', 'own decisions', 'choose for themselves'],
  15: ['new experiences', 'exciting', 'stimulation'],
  16: ['good time', 'comfortable', 'hedonism', 'enjoy life'],
  17: ['successful', 'capable', 'achievement'],
  18: ['authority', 'influence', 'dominance', 'lead'],
  19: ['wealthy', 'status', 'resources'],
  20: ['reputation', 'face', 'embarrassed'],
  21: ['safe', 'secure', 'personal security'],
  22: ['society', 'nation', 'societal security'],
  23: ['traditions', 'religion', 'culture', 'tradition'],
  24: ['obey', 'rules', 'authority', 'conformity'],
  25: ['avoid upsetting', 'disapprove', 'conformity interpersonal'],
  26: ['humble', 'modest', 'humility'],
  27: ['care', 'well-being', 'caring'],
  28: ['loyal', 'dependable', 'trustworthy'],
  29: ['equality', 'protection', 'weak', 'vulnerable', 'concern'],
  30: ['environment', 'nature', 'natural', 'harmony', 'peace', 'tolerance', 'understand different'],
};

function mapAnswersToTraitIds(answers: AnswerPayload[]): string[] {
  const lowerJoined = answers
    .map(a => a.answer || '')
    .join(' ')
    .toLowerCase();

  const selected: Set<number> = new Set();

  Object.entries(KEYWORD_TRAIT_MAP).forEach(([indexStr, keywords]) => {
    const index = Number(indexStr);
    if (index >= 31) return;
    for (const keyword of keywords) {
      if (lowerJoined.includes(keyword.toLowerCase())) {
        selected.add(index);
        break;
      }
    }
  });

  if (selected.size === 0 && lowerJoined.trim().length > 0) {
    const hash = Array.from(lowerJoined)
      .map(ch => ch.charCodeAt(0))
      .reduce((acc, code) => acc + code, 0);
    const count = 4;
    for (let i = 0; i < count; i += 1) {
      const idx = (hash + i * 7) % 31;
      selected.add(idx);
    }
  }

  return Array.from(selected).map(idx => String(idx));
}

export function registerMapAnswersRoute(app: Application): void {
  app.get('/api/map-answers/questions', (_req: Request, res: Response) => {
    return res.json({ questions: META_QUESTIONS });
  });

  app.post('/api/map-answers', async (req: Request, res: Response) => {
    const { personaId, answers, metadata } = req.body || {};

    if (!Array.isArray(answers)) {
      return res.status(400).json({ error: '`answers` must be an array' });
    }

    const sanitizedAnswers: AnswerPayload[] = answers
      .filter(
        (item: any) =>
          item &&
          typeof item.questionId === 'string' &&
          typeof item.answer === 'string',
      )
      .slice(0, 50)
      .map((item: any) => ({
        questionId: item.questionId,
        answer: item.answer.slice(0, 1000),
      }));

    let traits: number[];
    let llmUsed = false;
    let openaiRequest: { system: string; user: string } | undefined;
    let openaiResponse: string | undefined;

    const llmResult = await mapAnswersToTraitsWithLLM(sanitizedAnswers);
    if (llmResult.traits && llmResult.traits.length === 31) {
      traits = llmResult.traits;
      llmUsed = true;
      openaiRequest = llmResult.openaiRequest;
      openaiResponse = llmResult.openaiResponse;
    } else {
      const traitIds = mapAnswersToTraitIds(sanitizedAnswers);
      traits = buildTraitsVectorFromIds(traitIds);
    }

    const featureVectorForClassifier = buildClassifierVectorWithPlaceholders(traits);

    const body: Record<string, unknown> = {
      traits,
      featureVectorForClassifier,
      classifierVectorLayout: {
        description: 'Exact structure passed to classifier in the app (finalNarrative.js / MomentPlot.js). Non-trait slots are variable (X).',
        segments: [
          { name: 'age', length: CLASSIFIER_VECTOR_LAYOUT.age, indexStart: 0 },
          { name: 'gender', length: CLASSIFIER_VECTOR_LAYOUT.gender, indexStart: CLASSIFIER_VECTOR_LAYOUT.age },
          {
            name: 'relationship',
            length: CLASSIFIER_VECTOR_LAYOUT.relationship,
            indexStart: CLASSIFIER_VECTOR_LAYOUT.age + CLASSIFIER_VECTOR_LAYOUT.gender,
          },
          {
            name: 'emotions',
            length: CLASSIFIER_VECTOR_LAYOUT.emotions,
            indexStart:
              CLASSIFIER_VECTOR_LAYOUT.age +
              CLASSIFIER_VECTOR_LAYOUT.gender +
              CLASSIFIER_VECTOR_LAYOUT.relationship,
          },
          {
            name: 'traits',
            length: CLASSIFIER_VECTOR_LAYOUT.traits,
            indexStart:
              CLASSIFIER_VECTOR_LAYOUT.age +
              CLASSIFIER_VECTOR_LAYOUT.gender +
              CLASSIFIER_VECTOR_LAYOUT.relationship +
              CLASSIFIER_VECTOR_LAYOUT.emotions,
          },
          {
            name: 'narrativeGrid',
            length: CLASSIFIER_VECTOR_LAYOUT.narrativeGrid,
            indexStart:
              CLASSIFIER_VECTOR_LAYOUT.age +
              CLASSIFIER_VECTOR_LAYOUT.gender +
              CLASSIFIER_VECTOR_LAYOUT.relationship +
              CLASSIFIER_VECTOR_LAYOUT.emotions +
              CLASSIFIER_VECTOR_LAYOUT.traits,
          },
        ],
        totalLength: featureVectorForClassifier.length,
      },
      debug: {
        personaId: typeof personaId === 'string' ? personaId : null,
        metadata: metadata || null,
        receivedAnswers: sanitizedAnswers.length,
        matchedTraitIds: llmUsed ? null : Array.from({ length: 31 }, (_, i) => traits[i] === 1 ? String(i) : null).filter(Boolean) as string[],
        llmUsed,
      },
    };
    if (openaiRequest) body.openaiRequest = openaiRequest;
    if (openaiResponse !== undefined) body.openaiResponse = openaiResponse;

    // --- Persist to Firestore ---
    if (db) {
      try {
        const analysisData = {
          personaId: personaId || null,
          traits,
          featureVectorForClassifier,
          sanitizedAnswers,
          metadata: metadata || null,
          llmUsed,
          createdAt: new Date(),
        };
        const analysisRef = await db.collection('analyses').add(analysisData);
        body.analysisId = analysisRef.id;
      } catch (err) {
        console.error('Failed to save analysis to Firestore:', err);
      }
    }

    return res.json(body);
  });
}


