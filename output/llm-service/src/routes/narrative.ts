import { Application, Request, Response } from 'express';
import { OllamaService, NarrativeContext } from '../services/ollamaService';
import { InferenceService } from '../services/inferenceService';

export function registerNarrativeRoutes(app: Application): void {
  app.post('/api/v1/narrative/refine', async (req: Request, res: Response) => {
    const { text } = req.body || {};
    if (!text) return res.status(400).json({ error: 'Text is required' });

    try {
      const analysis = await OllamaService.refineNarrative(text);
      res.json({ data: { analysis } });
    } catch (error) {
      res.status(500).json({ error: 'Refinement failed' });
    }
  });

  app.post('/api/v1/narrative/generate', async (req: Request, res: Response) => {
    const context = req.body as NarrativeContext;
    try {
      const analysis = await OllamaService.analyzeFeelings(context);
      res.json({ data: { analysis } });
    } catch (error) {
      console.error('Narrative generation route error:', error);
      res.status(500).json({ error: 'Failed to generate narrative' });
    }
  });

  /**
   * Perform full inference from Persona IDs.
   */
  app.post('/api/v1/narrative/inference', async (req: Request, res: Response) => {
    const { characterAId, characterBId, flowType, emotions } = req.body || {};

    const pA = InferenceService.getPersona(characterAId);
    const pB = InferenceService.getPersona(characterBId);

    if (!pA || !pB) {
      return res.status(404).json({ error: 'One or both personas not found' });
    }

    try {
      // 1. Generate Traits (deterministic)
      const traitsA = InferenceService.generateTraits(pA.traitResponses);
      const traitsB = InferenceService.generateTraits(pB.traitResponses);

      // 2. Generate Prediction (deterministic)
      const prediction = InferenceService.generatePrediction(pA, pB);

      // 3. Generate Analysis (Ollama)
      const context: NarrativeContext = {
        mainChar: pA.name,
        otherChar: pB.name,
        traits: traitsA,
        feelings: emotions || ["curious"],
        flow: flowType || "dialogue",
        additionalContext: req.body.text
      };

      const analysis = await OllamaService.analyzeFeelings(context);

      res.json({
        data: {
          personas: { characterA: pA, characterB: pB },
          traits: { A: traitsA, B: traitsB },
          prediction,
          analysis
        }
      });
    } catch (error) {
      console.error('Inference route error:', error);
      res.status(500).json({ error: 'Failed to perform inference' });
    }
  });
}
