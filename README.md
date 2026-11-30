# CST3144 After-School Classes - Backend API

Express.js REST API backend for the **CST3144 After-School Classes & Activities** web application. Built using **Node.js**, **Express.js**, and the official native **MongoDB Node.js Driver** (strictly no Mongoose, conforming to coursework requirements).

---

## Table of Contents
- [Architecture & Tech Stack](#architecture--tech-stack)
- [Key Features](#key-features)
- [Project Directory Structure](#project-directory-structure)
- [Getting Started Locally](#getting-started-locally)
- [Environment Configuration](#environment-configuration)
- [API Reference](#api-reference)
  - [System & Health Check](#system--health-check)
  - [Lessons Endpoints](#lessons-endpoints)
  - [Search Endpoint](#search-endpoint)
  - [Orders Endpoints](#orders-endpoints)
  - [Static Images Middleware](#static-images-middleware)
- [Deployment on Render](#deployment-on-render)
- [Coursework Compliance Checklist](#coursework-compliance-checklist)

---

## Architecture & Tech Stack

- **Runtime**: Node.js (>= 18.0.0)
- **Framework**: Express.js (v4.21+)
- **Database**: MongoDB Atlas via official native driver `mongodb` (v6.12+)
- **Configuration**: `dotenv` for environment variable management
- **Security & Networking**: `cors` with cross-origin preflight handling, directory traversal guards on static assets
- **Process Management**: `nodemon` for live reloading during development

---

## Key Features

1. **Native MongoDB Driver Integration**: All queries utilize `MongoClient`, `db.collection('lesson')`, and `db.collection('order')` without any Object Document Mappers (no Mongoose).
2. **Custom Request Logger Middleware**: Asynchronously logs all incoming HTTP requests to the console capturing HTTP method, original URL, final HTTP response status code (via `res.on('finish')`), and ISO timestamp.
3. **Static Image Middleware with 404 Fallback**: Serves lesson images directly from `public/images/`. Enforces directory traversal sanitization and returns an informative JSON 404 error if an image file does not exist.
4. **Flexible Lesson Spaces Update**: The `PUT /lessons/:id` endpoint accepts any non-negative integer for `space`, allowing arbitrary space adjustments beyond +/-1.
5. **Full-Text Multi-Field Search**: The `GET /search?q=...` endpoint executes case-insensitive `$regex` queries across `topic` and `location`, while matching numeric queries against `price` and `space`.
6. **Cross-Origin Resource Sharing (CORS)**: Configured with `origin: '*'` and preflight caching (`maxAge: 86400`) to support requests from local Vite servers (`localhost:5173`) and deployed GitHub Pages frontends.

---

## Project Directory Structure

```text
backend/
├── middleware/
│   ├── logger.js          # Custom request logger middleware
│   └── staticImages.js    # Custom static image server & 404 handler
├── public/
│   └── images/            # Lesson image assets (robotics.png, math.png, etc.)
├── routes/
│   ├── lessons.js         # GET /lessons, GET /lessons/:id, PUT /lessons/:id, GET /search
│   └── orders.js          # POST /orders, GET /orders, GET /orders/:id
├── .env                   # Local environment variables (never committed)
├── .env.example           # Template for environment configuration
├── .gitignore             # Ignores node_modules, .env, and logs
├── db.js                  # Native MongoDB MongoClient connection manager
├── package.json           # Dependencies, engines, and start scripts
├── README.md              # Project and API documentation
└── server.js              # Application entrypoint & middleware assembly
```

---

## Getting Started Locally

### Prerequisites
- [Node.js](https://nodejs.org/) (v18.0.0 or higher recommended)
- [npm](https://www.npmjs.com/) (v9.0.0 or higher)
- A running MongoDB instance or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster

### 1. Installation
Clone the repository and install the dependencies:
```bash
cd backend
npm install
```

### 2. Configure Environment Variables
Copy the `.env.example` template to `.env`:
```bash
cp .env.example .env
```
Open `.env` and configure your credentials:
```env
PORT=3000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/
DB_NAME=cst3144_after_school
```

### 3. Start the Server
- **Development mode (with auto-reload):**
  ```bash
  npm run dev
  ```
- **Production mode:**
  ```bash
  npm start
  ```
The API server will listen at `http://localhost:3000`.

---

## Environment Configuration

| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `PORT` | Optional | `3000` | Port on which the HTTP server listens (Render injects this dynamically) |
| `NODE_ENV` | Optional | `development` | Environment mode (`development` or `production`) |
| `MONGODB_URI` | **Required** | None | MongoDB Atlas connection string (`mongodb+srv://...`) |
| `DB_NAME` | **Required** | None | Target database name inside MongoDB (e.g. `cst3144_after_school`) |

---

## API Reference

### System & Health Check

#### `GET /`
Returns general API status, version, runtime uptime, and route directory.
- **Status Codes**: `200 OK`
- **Example Response**:
  ```json
  {
    "name": "CST3144 After-School Classes Backend API",
    "status": "OK",
    "version": "1.0.0",
    "environment": "production",
    "uptime": "120s",
    "timestamp": "2026-11-29T22:45:00.000Z",
    "endpoints": {
      "health": "GET /health",
      "lessons": "GET /lessons, GET /lessons/:id, PUT /lessons/:id",
      "search": "GET /search?q=...",
      "orders": "POST /orders, GET /orders",
      "images": "GET /images/:filename"
    }
  }
  ```

#### `GET /health`
Dedicated health check probe for uptime monitors and cloud deployment platforms.
- **Status Codes**: `200 OK`
- **Response**: `{ "status": "healthy", "uptime": 120, "timestamp": "..." }`

---

### Lessons Endpoints

#### `GET /lessons`
Retrieves all lesson documents from the `lesson` collection.
- **Status Codes**: `200 OK`, `500 Internal Server Error`
- **Example Response**:
  ```json
  [
    {
      "_id": "64f1a2b3c4d5e6f7a8b9c0d1",
      "topic": "Mathematics",
      "location": "London",
      "price": 100,
      "space": 5,
      "image": "math.png"
    }
  ]
  ```

#### `GET /lessons/:id`
Retrieves a single lesson document by its 24-character hexadecimal ObjectId.
- **Parameters**: `id` (24-hex string)
- **Status Codes**: 
  - `200 OK`: Lesson retrieved successfully
  - `400 Bad Request`: Invalid ObjectId format
  - `404 Not Found`: Lesson does not exist

#### `PUT /lessons/:id`
Updates attributes on a lesson document (such as available `space` or `price`).
- **Parameters**: `id` (24-hex string)
- **Request Body (JSON)**:
  ```json
  {
    "space": 4
  }
  ```
- **Status Codes**:
  - `200 OK`: Lesson updated successfully (`{ "message": "Lesson updated successfully", "matchedCount": 1, "modifiedCount": 1 }`)
  - `400 Bad Request`: Invalid ObjectId format, negative spaces, or empty update body
  - `404 Not Found`: Lesson ID not found in database

---

### Search Endpoint

#### `GET /search?q=<query>` *(also mounted at `GET /lessons/search?q=<query>`)*
Executes live search against the `lesson` collection.
- **Query Parameter**: `q` (or `query`)
  - If omitted or empty: returns all lessons.
  - Matches `topic` or `location` using case-insensitive `$regex`.
  - If `q` is a valid number, also matches against `price` and `space`.
- **Status Codes**: `200 OK`

---

### Orders Endpoints

#### `POST /orders`
Creates and inserts a new order document into the `order` collection.
- **Request Body (JSON)**:
  ```json
  {
    "name": "Jane Doe",
    "phone": "07123456789",
    "lessonIds": ["64f1a2b3c4d5e6f7a8b9c0d1"],
    "spaces": 1,
    "lessons": [
      {
        "lessonId": "64f1a2b3c4d5e6f7a8b9c0d1",
        "topic": "Mathematics",
        "quantity": 1,
        "price": 100
      }
    ],
    "totalPrice": 100
  }
  ```
- **Validation Rules**:
  - `name`: Required string, letters and spaces only, minimum 2 characters.
  - `phone`: Required, numeric characters only, minimum 5 digits.
  - `lessonIds`: Non-empty array (or string) of valid 24-character hex ObjectIds.
  - `spaces`: Required positive integer (> 0).
- **Status Codes**:
  - `201 Created`: `{ "message": "Order placed successfully", "orderId": "...", "order": { ... } }`
  - `400 Bad Request`: Validation failure on input fields

#### `GET /orders`
Retrieves all customer orders sorted by creation date descending.
- **Status Codes**: `200 OK`

---

### Static Images Middleware

#### `GET /images/:filename`
Serves lesson icon assets directly from `backend/public/images/`.
- **Examples**:
  - `GET /images/math.png` -> Returns PNG image file (`200 OK`, `Content-Type: image/png`)
  - `GET /images/missing.png` -> Returns custom 404 JSON response:
    ```json
    {
      "error": "Image not found",
      "message": "Image 'missing.png' does not exist on this server."
    }
    ```
- **Security**: Traversal attempts like `GET /images/../../package.json` are rejected with `403 Access Denied`.

---

## Deployment on Render

This Express backend is configured for deployment on [Render](https://render.com/) as a **Web Service**:

1. **Push to GitHub**: Ensure all changes are committed and pushed to your GitHub repository.
2. **Create New Web Service**:
   - Log into Render and click **New +** > **Web Service**.
   - Connect your GitHub repository: `cst3144-after-school-backend`.
3. **Configure Settings**:
   - **Name**: `cst3144-after-school-backend` (or your choice)
   - **Region**: Choose the closest region (e.g. Frankfurt, London, Oregon)
   - **Branch**: `main`
   - **Root Directory**: Leave blank if the repository root is the backend, or set to `backend` if inside a monorepo.
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `node server.js`
4. **Environment Variables**:
   Under the **Environment** tab on Render, add:
   - `NODE_ENV`: `production`
   - `MONGODB_URI`: `mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/`
   - `DB_NAME`: `cst3144_after_school`
5. **MongoDB Atlas Network Access**:
   - In MongoDB Atlas, go to **Network Access** > **IP Access List**.
   - Click **Add IP Address** and add `0.0.0.0/0` (Allow access from anywhere). This is required because Render allocates dynamic outbound IP addresses.
6. **Health Check Path**:
   - Under **Advanced Settings**, set **Health Check Path** to `/health`.
7. **Deploy**:
   - Click **Create Web Service**. Once deployed, Render will provide your public URL (e.g. `https://cst3144-after-school-backend.onrender.com`).

---

## Coursework Compliance Checklist

- [x] **Node.js & Express.js**: Clean modular application structure.
- [x] **Native MongoDB Driver**: Uses `mongodb` MongoClient; strictly zero Mongoose or Axios dependencies.
- [x] **Custom Logger Middleware**: Logs method, URL, status code, and timestamp for all requests.
- [x] **Static Image Middleware**: Serves lesson images with path traversal protection and custom 404 JSON fallback.
- [x] **GET /lessons**: Returns all lessons from the `lesson` collection.
- [x] **POST /orders**: Validates and stores customer orders in the `order` collection.
- [x] **PUT /lessons/:id**: Updates any attributes, allowing `space` to be set to any valid number.
- [x] **Search Challenge**: Case-insensitive `$regex` matching across multiple fields with numeric matching.
- [x] **Clean HTTP Status Codes**: Explicit `200`, `201`, `400`, `403`, `404`, and `500` response handling.
- [x] **CORS Support**: Cross-origin requests and preflight `OPTIONS` fully supported for GitHub Pages.
