const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');

// Load environment variables from .env
dotenv.config();

// Import database connection manager
const { connectDB } = require('./db');

// Import custom middleware
const logger = require('./middleware/logger');
const staticImages = require('./middleware/staticImages');

// Import route handlers
const lessonRoutes = require('./routes/lessons');
const orderRoutes = require('./routes/orders');

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Cross-Origin Resource Sharing (CORS)
// Fully enabled for all origins (including GitHub Pages and local Vite frontend)
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400 // Cache preflight requests for 24 hours
}));

// Handle preflight OPTIONS requests across all routes
app.options('*', cors());

// 2. Body parser - parses JSON request payloads (for POST/PUT)
app.use(express.json());

// 3. Custom Logger Middleware - logs every incoming request with timestamp & status code
app.use(logger);

// 4. Static Images Middleware - serves lesson images from public/images with custom 404 handling
app.use('/images', staticImages);

// 5. Search endpoint - accessible directly at GET /search?q=... and GET /lessons/search?q=...
app.get('/search', lessonRoutes.searchLessons);

// 6. Teachers endpoint - returns distinct teachers across all lessons
app.get('/teachers', lessonRoutes.getTeachers);

// 7. Enrolment endpoint - returns total purchased spaces for a given lesson
app.get('/enrolment/:lessonid', orderRoutes.getEnrolment);

// 8. Core REST API routes
app.use('/lessons', lessonRoutes);
app.use('/orders', orderRoutes);

// 9. Dedicated Health Check Endpoint (used by Render and uptime monitors)
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// 10. Default root route (API status & health overview)
app.get('/', (req, res) => {
  res.status(200).json({
    name: 'CST3144 After-School Classes Backend API',
    status: 'OK',
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    uptime: `${Math.floor(process.uptime())}s`,
    timestamp: new Date().toISOString(),
    endpoints: {
      health: 'GET /health',
      lessons: 'GET /lessons, GET /lessons/:id, PUT /lessons/:id',
      teachers: 'GET /teachers',
      search: 'GET /search?q=... (or GET /lessons/search?q=...)',
      orders: 'POST /orders',
      enrolment: 'GET /enrolment/:lessonid',
      images: 'GET /images/:filename'
    }
  });
});

// 11. 404 Fallback for any undefined API routes
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Cannot ${req.method} ${req.originalUrl}`
  });
});

// 12. Centralized Error Handling Middleware
app.use((err, req, res, next) => {
  console.error('[Server Error]', err.message || err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: err.message || 'An unexpected error occurred on the server.'
  });
});

// Start Express server after initializing MongoDB connection
async function startServer() {
  try {
    await connectDB();
  } catch (dbErr) {
    console.error('[MongoDB Warning] Could not connect to MongoDB Atlas on startup:');
    console.error(' ', dbErr.message);
    console.log('[MongoDB Info] Verify your Atlas database user credentials in .env and ensure Atlas Network Access (IP Whitelist) allows your IP or 0.0.0.0/0.');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Express server running at http://0.0.0.0:${PORT} (environment: ${process.env.NODE_ENV || 'development'})`);
    console.log(`[Server] Health check:    http://localhost:${PORT}/health`);
    console.log(`[Server] Lessons endpoint: http://localhost:${PORT}/lessons`);
    console.log(`[Server] Search endpoint:  http://localhost:${PORT}/search?q=...`);
    console.log(`[Server] Orders endpoint:  http://localhost:${PORT}/orders`);
    console.log(`[Server] Images mounted:   http://localhost:${PORT}/images/`);
  });
}

// Start server if executed directly
if (require.main === module) {
  startServer();
}

module.exports = app;
