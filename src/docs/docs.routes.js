import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from './openapi.js';

export const docsRouter = Router();

docsRouter.get('/openapi.json', (req, res) => {
  res.json(openApiSpec);
});

// Garante a barra final para que os assets relativos do Swagger UI resolvam em /docs/.
docsRouter.get('/', (req, res, next) => {
  const [path, query] = req.originalUrl.split('?');
  if (!path.endsWith('/')) {
    return res.redirect(301, `${path}/${query ? `?${query}` : ''}`);
  }
  next();
});

docsRouter.use(
  '/',
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: 'Alianças Eternas API — Documentação',
    customCss: '.swagger-ui .topbar { display: none; }',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'list',
      defaultModelsExpandDepth: 1,
      filter: true,
      tryItOutEnabled: true,
      withCredentials: true,
    },
  }),
);
