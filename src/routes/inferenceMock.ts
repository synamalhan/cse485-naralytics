import { Application, Request, Response } from 'express';

/** Response shape matches app: inferenceResponse.data.data.prediction (see finalNarrative.js / MomentPlot.js). */
export function registerInferenceMockRoute(app: Application): void {
  app.post('/api/v1/inference', (req: Request, res: Response) => {
    const { vector, model } = req.body || {};

    if (!Array.isArray(vector)) {
      return res.status(400).json({ error: '`vector` must be an array of numbers' });
    }

    const flatVector = vector.map((v: any) => Number(v) || 0);

    const outputLength = Math.min(Math.max(Math.floor(flatVector.length / 4), 8), 128);

    const prediction: number[] = [];
    for (let i = 0; i < outputLength; i += 1) {
      const start = Math.floor((i * flatVector.length) / outputLength);
      const end = Math.floor(((i + 1) * flatVector.length) / outputLength);
      const slice = flatVector.slice(start, Math.max(start + 1, end));
      const avg =
        slice.reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0) /
        (slice.length || 1);
      const score = 1 / (1 + Math.exp(-avg));
      prediction.push(score);
    }

    return res.json({
      data: {
        prediction,
        model: typeof model === 'string' ? model : null,
      },
    });
  });
}

