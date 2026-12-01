import 'dotenv/config';
import { createApp } from './app.js';
import { appOptions, serverMode } from './config.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3001);
const app = createApp(appOptions());
app.listen(port, host, () =>
  console.log(`Branchboard API (${serverMode()} mode) ready on http://${host}:${port}`),
);
