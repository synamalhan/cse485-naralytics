import express from 'express';
import cors from 'cors';
import path from 'path';
import { config } from './config';
import { registerMapAnswersRoute } from './routes/mapAnswers';
import { registerInferenceMockRoute } from './routes/inferenceMock';
import { registerFeatureVectorRoute } from './routes/featureVector';
import { registerChatTraitsRoute } from './routes/chatTraits';
import { registerStoryChatRoute } from './routes/storyChat';
import { registerPersonasRoutes } from './routes/personas';
import { registerNarrativeChatRoute } from './routes/narrativeChat';
import { registerAnalysisChatRoutes } from './routes/analysisChat';
import { getOpenAIStatus } from './services/llmTraitMapper';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/llm-status', async (_req, res) => {
  try {
    const result = await getOpenAIStatus();
    res.json(result);
  } catch (err) {
    res.json({ status: 'error', message: err instanceof Error ? err.message : 'Unknown error' });
  }
});

registerMapAnswersRoute(app);
registerFeatureVectorRoute(app);
registerInferenceMockRoute(app);
registerChatTraitsRoute(app);
registerStoryChatRoute(app);
registerPersonasRoutes(app);
registerNarrativeChatRoute(app);
registerAnalysisChatRoutes(app);

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`Mock backend listening on http://localhost:${config.port}`);
});
