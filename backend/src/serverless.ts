import serverless from 'serverless-http';
import { createApp } from './app.js';

const app = createApp();
const serverlessHandler = serverless(app);

export const handler = async (
  event: { path?: string; [key: string]: unknown },
  context: Record<string, unknown>
) => {
  if (event.path && event.path.startsWith('/.netlify/functions/api')) {
    const stripped = event.path.replace(/^\/\.netlify\/functions\/api/, '') || '/';
    event.path = stripped.startsWith('/api')
      ? stripped
      : `/api${stripped.startsWith('/') ? stripped : `/${stripped}`}`;
  }
  return serverlessHandler(event, context);
};
