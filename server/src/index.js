import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './lib/env.js';
import { authRouter } from './routes/auth.routes.js';
import { complaintsRouter } from './routes/complaints.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { softwareRouter } from './routes/software.routes.js';
import { infraRouter } from './routes/infra.routes.js';
import { laptopRequestsRouter } from './routes/laptopRequests.routes.js';
import { auditRouter } from './routes/audit.routes.js';
import { apiLimiter, loginLimiter } from './middleware/rateLimit.js';

const app = express();

app.use(cors({ origin: env.clientOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());

// Everything namespaced under /api/rct so this can be mounted inside a
// larger app (e.g. Synapse) later without colliding with its own /api routes.
const rct = express.Router();
rct.use(apiLimiter);
rct.get('/health', (req, res) => res.json({ status: 'ok', service: 'irc' }));
rct.post('/auth/login', loginLimiter);
rct.use('/auth', authRouter);
rct.use('/complaints', complaintsRouter);
rct.use('/dashboard', dashboardRouter);
rct.use('/software', softwareRouter);
rct.use('/infra', infraRouter);
rct.use('/laptop-requests', laptopRequestsRouter);
rct.use('/audit', auditRouter);

app.use('/api/rct', rct);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(env.port, () => {
  console.log(`IRC server listening on http://localhost:${env.port}`);
});
