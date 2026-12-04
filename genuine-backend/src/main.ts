import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import cors from 'cors';
import compression from 'compression';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import { AppModule } from './app.module';
import { LoggerService } from './common/logger/logger.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: new LoggerService(),
    bodyParser: false,
  });

  // Profile-photo requests may contain up to 5 MB of image data.
  // Bound JSON size while allowing base64 request overhead.
  app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: true, limit: '8mb' }));
  // Number of proxy hops in front of the API that append to X-Forwarded-For, so req.ip is the
  // real client (per-IP rate limits and audit IPs depend on it). 1 = one load balancer. When the
  // web app calls the API through its public URL, the request passes the host's edge twice
  // (browser → edge → web → edge → API): use 2, or every user shares the web server's address.
  app
    .getHttpAdapter()
    .getInstance()
    .set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));

  const bodyParserErrorHandler: ErrorRequestHandler = (error, _request, response, next) => {
    const type = (error as { type?: unknown } | null)?.type;
    if (type === 'entity.parse.failed') {
      response.status(400).json({ statusCode: 400, message: 'Malformed JSON request body' });
      return;
    }
    if (type === 'entity.too.large') {
      response.status(413).json({ statusCode: 413, message: 'Request body is too large' });
      return;
    }
    next(error);
  };
  app.use(bodyParserErrorHandler);

  const logger = new LoggerService();

  // CORS Configuration
  const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => {
      try {
        return new URL(origin).origin;
      } catch {
        return origin;
      }
    });
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
      credentials: true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      allowedHeaders: 'Content-Type,Authorization,Idempotency-Key',
    }),
  );

  // API responses are tenant/user data: browsers, the PWA worker, proxies and CDNs must not
  // store them by default. Handlers that serve cacheable media set their own header later.
  app.use((_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
    next();
  });

  // Compression
  app.use(compression());

  // Global prefix
  app.setGlobalPrefix('api/v1');

  // Swagger Documentation
  const config = new DocumentBuilder()
    .setTitle('Mizania Business Suite API')
    .setDescription('Business records, sales, inventory, purchasing, and finance API')
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      'JWT',
    )
    .addTag('auth', 'Authentication')
    .addTag('business', 'Business Profile')
    .addTag('products', 'Products Management')
    .addTag('customers', 'Customers Management')
    .addTag('suppliers', 'Suppliers Management')
    .addTag('purchases', 'Purchase Orders')
    .addTag('sales', 'Sales Invoices')
    .addTag('inventory', 'Inventory Management')
    .addTag('payments', 'Payments')
    .addTag('expenses', 'Expenses Management')
    .addTag('reports', 'Reports & Analytics')
    .addTag('notifications', 'Notifications, templates, inbox and delivery')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(process.env.PORT || process.env.API_PORT || 3002);
  await app.listen(port, '0.0.0.0');

  logger.log(`🚀 Application is running on: http://localhost:${port}`);
  logger.log(`📚 Swagger docs: http://localhost:${port}/api/docs`);
}

bootstrap().catch((error) => {
  console.error('Failed to start application:', error);
  process.exit(1);
});
