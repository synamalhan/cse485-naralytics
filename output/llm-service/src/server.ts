import express from 'express';
import cors from 'cors';
import path from 'path';
import { config } from './config';
import { registerNarrativeRoutes } from './routes/narrative';

const app = express();

app.use(cors());
app.use(express.json());

const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'naralytics-llm-service' });
});

registerNarrativeRoutes(app);

app.listen(config.port, () => {
  console.log(`LLM Service listening on http://localhost:${config.port}`);
});
