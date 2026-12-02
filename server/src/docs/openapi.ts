/**
 * OpenAPI 3.0 description of the web-backend API.
 * Served as JSON at GET /api/openapi.json (see app.ts).
 *
 * Hand-authored in structured sections mirroring src/app.ts router mounts;
 * shared error envelope/pagination live under components. Auth schemes:
 * session cookie (cv_access) or bearer JWT. Code-sync endpoints live in the
 * separate git-service. The Prometheus scrape endpoint (/api/metrics) is
 * intentionally undocumented.
 */

// ——— authoring helpers ———

const SECURED = [{ cookieAuth: [] }, { bearerAuth: [] }];

const ERROR_REF: Record<string, { $ref: string }> = {
  '400': { $ref: '#/components/responses/BadRequest' },
  '401': { $ref: '#/components/responses/Unauthorized' },
  '403': { $ref: '#/components/responses/Forbidden' },
  '404': { $ref: '#/components/responses/NotFound' },
  '413': { $ref: '#/components/responses/PayloadTooLarge' },
  '429': { $ref: '#/components/responses/RateLimited' },
};

interface OpSpec {
  summary: string;
  description?: string;
  secure?: boolean;
  parameters?: unknown[];
  requestBody?: unknown;
  /** 200-response description (defaults to "Success"). */
  ok?: string;
  /** Additional documented error statuses besides the automatic 401 for secured ops. */
  errors?: Array<'400' | '401' | '403' | '404' | '413' | '429'>;
}

function op(tag: string, spec: OpSpec): Record<string, unknown> {
  const { summary, description, secure = true, parameters, requestBody, ok, errors = [] } = spec;
  const responses: Record<string, unknown> = { '200': { description: ok ?? 'Success' } };
  if (secure) responses['401'] = ERROR_REF['401'];
  for (const code of errors) responses[code] = ERROR_REF[code];
  return {
    tags: [tag],
    summary,
    ...(description ? { description } : {}),
    ...(secure ? { security: SECURED } : {}),
    ...(parameters ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    responses,
  };
}

/** Path parameter definition helper. */
function pathParam(name: string, description: string): unknown {
  return { name, in: 'path', required: true, schema: { type: 'string' }, description };
}

function jsonBody(schema: unknown): unknown {
  return { required: true, content: { 'application/json': { schema } } };
}

const PLATFORM_ENUM = ['leetcode', 'codeforces', 'codechef', 'hackerrank'];

// ——— spec ———

export const openapiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Overlay Web Backend API',
    version: '1.0.0',
    description:
      'Full web-backend surface: auth, multi-platform stats aggregation, platform connections, settings, ' +
      'social graph (follow/messages/notifications), contests/arenas/tournaments/study rooms, games, AI helpers, ' +
      'judge proxy, analytics, and opt-in public profiles. Code sync to GitHub is served by the separate ' +
      'git-service (POST /api/sync, POST /api/ingest) and is not described here.',
  },
  servers: [
    { url: 'http://localhost:4000', description: 'Local development' },
  ],
  tags: [
    { name: 'Meta' },
    { name: 'Health' },
    { name: 'Auth' },
    { name: 'Platforms' },
    { name: 'Stats' },
    { name: 'Public' },
    { name: 'GitHub Repos' },
    { name: 'Notifications' },
    { name: 'Settings' },
    { name: 'Users' },
    { name: 'Messages' },
    { name: 'Contests' },
    { name: 'Arenas' },
    { name: 'Tournaments' },
    { name: 'AI' },
    { name: 'Judge' },
    { name: 'Study Rooms' },
    { name: 'Games' },
    { name: 'Analytics' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'cv_access' },
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    responses: {
      BadRequest: {
        description: 'Validation failed',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
      Unauthorized: {
        description: 'Missing or invalid token',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
      Forbidden: {
        description: 'Not allowed for this user',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
      NotFound: {
        description: 'Resource not found',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
      PayloadTooLarge: {
        description: 'Upload exceeds the size cap',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
      RateLimited: {
        description: 'Rate limit exceeded',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: { error: { type: 'object', properties: { message: { type: 'string' } } } },
      },
      Health: {
        type: 'object',
        properties: { status: { type: 'string' }, timestamp: { type: 'string', format: 'date-time' } },
      },
      PlatformConnection: {
        type: 'object',
        properties: {
          platform: { type: 'string', enum: PLATFORM_ENUM },
          username: { type: 'string' },
          syncEnabled: { type: 'boolean' },
          tokenStatus: { type: 'string' },
        },
      },
      CursorPage: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: 'object' } },
          nextCursor: { type: 'string', nullable: true },
        },
      },
    },
  },
  paths: {
    // ——— app-level (app.ts) ———
    '/api/openapi.json': {
      get: op('Meta', { summary: 'This document', secure: false }),
    },
    '/api/csrf-token': {
      get: op('Meta', {
        summary: 'Fetch a CSRF token',
        description:
          'Seeds the csrf-token cookie (double-submit pattern); clients echo it via the X-CSRF-Token header on state-changing requests.',
        secure: false,
      }),
    },
    '/api/health': {
      get: op('Health', { summary: 'Service liveness', secure: false, ok: 'OK' }),
    },
    '/api/health/db': {
      get: op('Health', {
        summary: 'Database health check',
        description: 'Runs a trivial query against PostgreSQL; returns 503 if unreachable.',
        secure: false,
        ok: 'Database reachable',
      }),
    },

    // ——— auth.routes.ts (/api/auth) ———
    '/api/auth/github': {
      post: op('Auth', {
        summary: 'GitHub OAuth login/callback',
        description: 'Exchanges the GitHub OAuth code (or relayed callback payload) for a Overlay session.',
        secure: false,
        errors: ['400', '429'],
      }),
    },
    '/api/auth/github/mobile': {
      get: op('Auth', { summary: 'GitHub OAuth callback for mobile/deep-link flow', secure: false, errors: ['400'] }),
    },
    '/api/auth/mobile/exchange': {
      post: op('Auth', { summary: 'Exchange a mobile one-time auth code for tokens', secure: false, errors: ['400', '429'] }),
    },
    '/api/auth/google': {
      post: op('Auth', { summary: 'Google OAuth login/callback', secure: false, errors: ['400', '429'] }),
    },
    '/api/auth/email': {
      post: op('Auth', {
        summary: 'Request a magic-link email login',
        description: 'Sends a single-use sign-in link to the given address.',
        secure: false,
        errors: ['400', '429'],
      }),
    },
    '/api/auth/email/verify': {
      post: op('Auth', { summary: 'Verify a magic-link token and open a session', secure: false, errors: ['400', '429'] }),
    },
    '/api/auth/refresh': {
      post: op('Auth', { summary: 'Rotate the access token using the refresh cookie', secure: false, errors: ['401'] }),
    },
    '/api/auth/logout': {
      post: op('Auth', { summary: 'Revoke the current session and clear cookies' }),
    },
    '/api/auth/me': {
      get: op('Auth', { summary: 'Current authenticated user', ok: 'The user tied to the session token' }),
    },
    '/api/auth/extension-token': {
      get: op('Auth', { summary: 'Mint a short-lived token for the browser extension' }),
    },
    '/api/auth/extension/sessions': {
      get: op('Auth', { summary: 'List active extension sessions' }),
      delete: op('Auth', { summary: 'Revoke all extension sessions' }),
    },
    '/api/auth/extension/sessions/{jti}': {
      delete: op('Auth', { summary: 'Revoke one extension session', parameters: [pathParam('jti', 'Session JWT ID')], errors: ['404'] }),
    },

    // ——— platform.routes.ts (/api/platforms) ———
    '/api/platforms': {
      get: op('Platforms', { summary: 'List the current user’s platform connections', ok: 'Connections with sync/token status' }),
    },
    '/api/platforms/connect': {
      post: op('Platforms', {
        summary: 'Connect a competitive-programming platform',
        description:
          'Links a public profile by username; an optional platform session token enables code sync. ' +
          'Tokens are stored AES-256-GCM encrypted.',
        requestBody: jsonBody({
          type: 'object',
          required: ['platform', 'username'],
          properties: {
            platform: { type: 'string', enum: PLATFORM_ENUM },
            username: { type: 'string' },
            sessionToken: { type: 'string', description: 'Optional; enables code sync for this platform.' },
          },
        }),
        errors: ['400', '429'],
      }),
    },
    '/api/platforms/{platform}/verify/start': {
      post: op('Platforms', {
        summary: 'Start profile-ownership verification',
        description: 'Returns a challenge the user must place in their platform profile/bio.',
        parameters: [pathParam('platform', 'Platform code')],
        errors: ['400', '404', '429'],
      }),
    },
    '/api/platforms/{platform}/verify/check': {
      post: op('Platforms', {
        summary: 'Check whether the verification challenge is visible',
        parameters: [pathParam('platform', 'Platform code')],
        errors: ['400', '404', '429'],
      }),
    },
    '/api/platforms/{platform}/verify/extension': {
      post: op('Platforms', {
        summary: 'Verify ownership via an extension-captured session proof',
        parameters: [pathParam('platform', 'Platform code')],
        errors: ['400', '404', '429'],
      }),
    },
    '/api/platforms/{platform}': {
      delete: op('Platforms', {
        summary: 'Disconnect a platform',
        description: 'Removes the connection and purges any stored session token; stops future syncing immediately.',
        parameters: [{ name: 'platform', in: 'path', required: true, schema: { type: 'string', enum: PLATFORM_ENUM } }],
        errors: ['404'],
      }),
    },

    // ——— stats.routes.ts (/api/stats) ———
    '/api/stats': {
      get: op('Stats', {
        summary: 'Aggregated stats for the current user',
        description: 'Multi-platform totals, difficulty breakdowns, and activity across all connected platforms.',
        ok: 'Aggregated dashboard stats',
      }),
    },

    // ——— public.routes.ts (/api/public) ———
    '/api/public/avatar/{id}': {
      get: op('Public', { summary: 'Serve a user avatar image', secure: false, parameters: [pathParam('id', 'Avatar id')], errors: ['404'] }),
    },
    '/api/public/{handle}': {
      get: op('Public', {
        summary: 'Public profile by handle',
        description:
          'Opt-in aggregated public profile: totals, difficulty breakdown, activity heatmap. Never includes code or tokens. ' +
          'Ownership-verified platforms only, with one legacy exception: if the user has connections but none verified, ' +
          'all of them stay visible and the response carries `unverified: true` so clients can render a ' +
          '"platforms pending verification" notice.',
        secure: false,
        parameters: [pathParam('handle', 'Public handle')],
        errors: ['404'],
      }),
    },

    // ——— githubRepo.routes.ts (/api/github-repos) ———
    '/api/github-repos': {
      get: op('GitHub Repos', { summary: 'Get the caller’s configured sync repositories' }),
      post: op('GitHub Repos', { summary: 'Set up (or replace) the GitHub repo used for code sync', errors: ['400'] }),
    },

    // ——— notification.routes.ts (/api/notifications) ———
    '/api/notifications': {
      get: op('Notifications', { summary: 'List the caller’s notifications', ok: 'Notifications page' }),
    },
    '/api/notifications/read-all': {
      post: op('Notifications', { summary: 'Mark all notifications as read' }),
    },

    // ——— settings.routes.ts (/api/settings) ———
    '/api/settings': {
      get: op('Settings', { summary: 'Get the caller’s settings' }),
      patch: op('Settings', { summary: 'Update settings fields', errors: ['400'] }),
    },
    '/api/settings/avatar': {
      post: op('Settings', { summary: 'Upload a profile avatar', errors: ['400', '413', '429'] }),
    },
    '/api/settings/export': {
      get: op('Settings', { summary: 'Export the caller’s data (GDPR-style download)' }),
    },
    '/api/settings/account': {
      delete: op('Settings', { summary: 'Delete the caller’s account and purge personal data' }),
    },

    // ——— follow.routes.ts (/api/users) ———
    '/api/users/search': {
      get: op('Users', { summary: 'Search users by handle/name', secure: false, parameters: [], errors: ['429'] }),
    },
    '/api/users/{handle}/follow': {
      post: op('Users', { summary: 'Follow a user', parameters: [pathParam('handle', 'Target handle')], errors: ['404'] }),
      delete: op('Users', { summary: 'Unfollow a user', parameters: [pathParam('handle', 'Target handle')], errors: ['404'] }),
    },
    '/api/users/{handle}/followers': {
      get: op('Users', { summary: 'List a user’s followers', secure: false, parameters: [pathParam('handle', 'Target handle')] }),
    },
    '/api/users/{handle}/following': {
      get: op('Users', { summary: 'List who a user follows', secure: false, parameters: [pathParam('handle', 'Target handle')] }),
    },

    // ——— message.routes.ts (/api/messages) ———
    '/api/messages': {
      get: op('Messages', { summary: 'List conversations for the caller', ok: 'Conversation summaries' }),
    },
    '/api/messages/unread-count': {
      get: op('Messages', { summary: 'Total unread DM count' }),
    },
    '/api/messages/attachment': {
      post: op('Messages', {
        summary: 'Upload a DM attachment (base64, size-capped)',
        requestBody: jsonBody({ type: 'object', properties: { data: { type: 'string', format: 'base64' } } }),
        errors: ['400', '413', '429'],
      }),
    },
    '/api/messages/attachment/{id}': {
      get: op('Messages', { summary: 'Fetch a DM attachment', parameters: [pathParam('id', 'Attachment id')], errors: ['404'] }),
    },
    '/api/messages/{handle}': {
      get: op('Messages', { summary: 'Get (or open) the conversation with a user', parameters: [pathParam('handle', 'Peer handle')], errors: ['404'] }),
      post: op('Messages', {
        summary: 'Send a DM to a user',
        requestBody: jsonBody({ type: 'object', properties: { body: { type: 'string' } } }),
        parameters: [pathParam('handle', 'Peer handle')],
        errors: ['404', '429'],
      }),
    },
    '/api/messages/{handle}/typing': {
      post: op('Messages', {
        summary: 'Emit a typing indicator to the peer',
        parameters: [pathParam('handle', 'Peer handle')],
        errors: ['429'],
      }),
    },

    // ——— contest.routes.ts (/api/contests) ———
    '/api/contests': {
      get: op('Contests', { summary: 'List the caller’s contests', ok: 'Contest list' }),
      post: op('Contests', { summary: 'Create a contest', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/contests/join': {
      post: op('Contests', {
        summary: 'Join a contest by invite/code',
        requestBody: jsonBody({ type: 'object', properties: { code: { type: 'string' } } }),
        errors: ['404', '429'],
      }),
    },
    '/api/contests/{id}': {
      get: op('Contests', { summary: 'Get contest detail', parameters: [pathParam('id', 'Contest id')], errors: ['404'] }),
      patch: op('Contests', { summary: 'Update a contest you own', parameters: [pathParam('id', 'Contest id')], errors: ['403', '404'] }),
      delete: op('Contests', { summary: 'Delete a contest you own', parameters: [pathParam('id', 'Contest id')], errors: ['403', '404'] }),
    },
    '/api/contests/{id}/problems': {
      post: op('Contests', {
        summary: 'Add a problem to a contest (statement fetched + sanitized server-side)',
        requestBody: jsonBody({ type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri' } } }),
        parameters: [pathParam('id', 'Contest id')],
        errors: ['400', '403', '404', '429'],
      }),
    },
    '/api/contests/{id}/problems/{problemId}': {
      delete: op('Contests', {
        summary: 'Remove a problem from a contest',
        parameters: [pathParam('id', 'Contest id'), pathParam('problemId', 'Contest problem id')],
        errors: ['403', '404'],
      }),
    },

    // ——— arena.routes.ts (/api/arenas) ———
    '/api/arenas': {
      get: op('Arenas', { summary: 'List arenas visible to the caller' }),
      post: op('Arenas', { summary: 'Create an arena', errors: ['400', '429'] }),
    },
    '/api/arenas/join': {
      post: op('Arenas', { summary: 'Join an arena by code', errors: ['404', '429'] }),
    },
    '/api/arenas/{id}': {
      get: op('Arenas', { summary: 'Arena detail/state', parameters: [pathParam('id', 'Arena id')], errors: ['404'] }),
      delete: op('Arenas', { summary: 'Delete an arena you own', parameters: [pathParam('id', 'Arena id')], errors: ['403', '404'] }),
    },
    '/api/arenas/{id}/start': {
      post: op('Arenas', { summary: 'Start an arena match', parameters: [pathParam('id', 'Arena id')], errors: ['403', '404', '429'] }),
    },
    '/api/arenas/{id}/end': {
      post: op('Arenas', { summary: 'End an arena match', parameters: [pathParam('id', 'Arena id')], errors: ['403', '404'] }),
    },
    '/api/arenas/{id}/leave': {
      post: op('Arenas', { summary: 'Leave an arena', parameters: [pathParam('id', 'Arena id')], errors: ['404'] }),
    },
    '/api/arenas/{id}/report': {
      post: op('Arenas', {
        summary: 'Submit match result report',
        requestBody: jsonBody({ type: 'object' }),
        parameters: [pathParam('id', 'Arena id')],
        errors: ['404', '429'],
      }),
    },

    // ——— tournament.routes.ts (/api/tournaments) ———
    '/api/tournaments': {
      get: op('Tournaments', { summary: 'List tournaments visible to the caller' }),
      post: op('Tournaments', { summary: 'Create a tournament', errors: ['400', '429'] }),
    },
    '/api/tournaments/join': {
      post: op('Tournaments', { summary: 'Join a tournament', errors: ['404', '429'] }),
    },
    '/api/tournaments/{id}': {
      get: op('Tournaments', { summary: 'Tournament detail/bracket', parameters: [pathParam('id', 'Tournament id')], errors: ['404'] }),
      delete: op('Tournaments', { summary: 'Delete a tournament you own', parameters: [pathParam('id', 'Tournament id')], errors: ['403', '404'] }),
    },
    '/api/tournaments/{id}/arenas': {
      post: op('Tournaments', {
        summary: 'Attach an arena to a tournament',
        requestBody: jsonBody({ type: 'object' }),
        parameters: [pathParam('id', 'Tournament id')],
        errors: ['400', '403', '404', '429'],
      }),
    },

    // ——— ai.routes.ts (/api/ai) ———
    '/api/ai/hint': {
      post: op('AI', {
        summary: 'Get a hint for a problem',
        requestBody: jsonBody({ type: 'object', properties: { url: { type: 'string' }, context: { type: 'string' } } }),
        errors: ['400', '429'],
      }),
    },
    '/api/ai/analyze': {
      post: op('AI', { summary: 'Analyze the caller’s solution attempt', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/ai/explain': {
      post: op('AI', { summary: 'Explain a concept or editorial snippet', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/ai/tags': {
      post: op('AI', { summary: 'Predict problem tags via LLM classifier', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/ai/classify': {
      post: op('AI', { summary: 'Classify a problem into topics/difficulty', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/ai/recommend': {
      get: op('AI', { summary: 'Personalized practice recommendations' }),
    },

    // ——— judge.routes.ts (/api/judge) ———
    '/api/judge/status': {
      get: op('Judge', { summary: 'Judge availability/pool status' }),
    },
    '/api/judge/run': {
      post: op('Judge', {
        summary: 'Run code against sample cases',
        requestBody: jsonBody({ type: 'object', required: ['code'], properties: { code: { type: 'string' }, language: { type: 'string' } } }),
        errors: ['400', '429'],
      }),
    },

    // ——— studyroom.routes.ts (/api/rooms) ———
    '/api/rooms': {
      get: op('Study Rooms', { summary: 'List study rooms for the caller' }),
      post: op('Study Rooms', { summary: 'Create a study room', errors: ['400', '429'] }),
    },
    '/api/rooms/join': {
      post: op('Study Rooms', { summary: 'Join a room by code', errors: ['404', '429'] }),
    },
    '/api/rooms/{id}': {
      get: op('Study Rooms', { summary: 'Room detail/members', parameters: [pathParam('id', 'Room id')], errors: ['404'] }),
      patch: op('Study Rooms', { summary: 'Update a room you own', parameters: [pathParam('id', 'Room id')], errors: ['403', '404'] }),
      delete: op('Study Rooms', { summary: 'Delete a room you own', parameters: [pathParam('id', 'Room id')], errors: ['403', '404'] }),
    },
    '/api/rooms/{id}/leave': {
      post: op('Study Rooms', { summary: 'Leave a room', parameters: [pathParam('id', 'Room id')], errors: ['404'] }),
    },
    '/api/rooms/{id}/kick': {
      post: op('Study Rooms', { summary: 'Remove a member (owner only)', requestBody: jsonBody({ type: 'object' }), parameters: [pathParam('id', 'Room id')], errors: ['403', '404'] }),
    },
    '/api/rooms/{id}/transfer': {
      post: op('Study Rooms', { summary: 'Transfer room ownership', requestBody: jsonBody({ type: 'object' }), parameters: [pathParam('id', 'Room id')], errors: ['403', '404'] }),
    },
    '/api/rooms/{id}/regenerate-code': {
      post: op('Study Rooms', { summary: 'Regenerate the join code', parameters: [pathParam('id', 'Room id')], errors: ['403', '404'] }),
    },
    '/api/rooms/{id}/messages': {
      get: op('Study Rooms', { summary: 'Recent room chat messages', parameters: [pathParam('id', 'Room id')], errors: ['404'] }),
    },
    '/api/rooms/{id}/voice-token': {
      post: op('Study Rooms', { summary: 'Mint a LiveKit voice token for the room', parameters: [pathParam('id', 'Room id')], errors: ['403', '404'] }),
    },

    // ——— game.routes.ts (/api/games) ———
    '/api/games/2048/me': {
      get: op('Games', { summary: 'Caller’s best 2048 score' }),
    },
    '/api/games/2048/score': {
      post: op('Games', { summary: 'Submit a 2048 score', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/games/2048/leaderboard': {
      get: op('Games', { summary: '2048 leaderboard' }),
    },
    '/api/games/wallet': {
      get: op('Games', { summary: 'Coin wallet balance' }),
    },
    '/api/games/redeem': {
      post: op('Games', { summary: 'Redeem coins for a reward', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/games/select-badge': {
      post: op('Games', { summary: 'Select the equipped badge', requestBody: jsonBody({ type: 'object' }), errors: ['400'] }),
    },
    '/api/games/send': {
      post: op('Games', { summary: 'Send coins to another user', requestBody: jsonBody({ type: 'object' }), errors: ['400', '429'] }),
    },
    '/api/games/coins-leaderboard': {
      get: op('Games', { summary: 'Coin balance leaderboard' }),
    },
    '/api/games/online': {
      get: op('Games', { summary: 'Currently online users' }),
    },

    // ——— analytics.routes.ts (/api/analytics) ———
    '/api/analytics/track': {
      post: op('Analytics', {
        summary: 'Record a product-analytics event',
        description: 'Accepts anonymous events; attributes them to the caller when a session cookie is present.',
        secure: false,
        requestBody: jsonBody({ type: 'object', required: ['name'], properties: { name: { type: 'string' }, props: { type: 'object' } } }),
        errors: ['400', '429'],
      }),
    },
    '/api/analytics/funnel': {
      get: op('Analytics', { summary: 'Funnel conversion report (internal/admin use)', errors: ['403'] }),
    },
  },
};
