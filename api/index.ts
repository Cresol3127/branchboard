// Vercel Function entry: the same Express app, in hosted mode, without listen().
import { createApp } from '../server/app.js';
import { appOptions } from '../server/config.js';

export default createApp(appOptions({ ...process.env, BRANCHBOARD_MODE: 'hosted' }));
