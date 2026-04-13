import { Application, Request, Response } from 'express';
import { buildFullFeatureVector } from '../services/featureBuilder';

export function registerFeatureVectorRoute(app: Application): void {
  app.post('/api/feature-vector', (req: Request, res: Response) => {
    try {
      const { age, gender, relationship, emotions, traits, narrativeGrid } = req.body;

      const vector = buildFullFeatureVector({
        age,
        gender,
        relationship,
        emotions,
        traits,
        narrativeGrid,
      });

      return res.json({
        vector,
        length: vector.length,
      });
    } catch (err: any) {
      return res.status(400).json({
        error: 'Failed to build feature vector',
        message: err?.message ?? 'Unknown error',
      });
    }
  });
}

