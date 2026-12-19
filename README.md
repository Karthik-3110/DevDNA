# DevDNA

> Explore GitHub profiles, discover repositories, and understand the code behind a project.

[![React](https://img.shields.io/badge/React-Frontend-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-Backend-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Database-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![GitHub API](https://img.shields.io/badge/GitHub-REST_API-181717?logo=github&logoColor=white)](https://docs.github.com/en/rest)
[![Google Gemini](https://img.shields.io/badge/AI-Google_Gemini-8E75B2?logo=googlegemini&logoColor=white)](https://ai.google.dev/)

**Live application:** https://devdna-r9c6.onrender.com

---

## Table of Contents

- [About](#about)
- [Features](#features)
- [Application Workflow](#application-workflow)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [Deployment](#deployment)
- [Data, Caching, and API Usage](#data-caching-and-api-usage)
- [Security](#security)
- [Limitations](#limitations)
- [Contributing](#contributing)

## About

**DevDNA** is a web application for exploring public GitHub developer profiles and understanding the repositories behind them. Search for a GitHub username to review profile information, repository statistics, programming languages, and development activity. Open a repository to inspect its files, explore its structure, review available architecture insights, and ask questions about its code.

DevDNA brings profile discovery and repository exploration into one workspace. It uses GitHub as the source of public developer and repository information, MongoDB for application storage and caching, and Google Gemini for selected AI-assisted features.

## Features

### Developer Profiles

- Search for public GitHub users by username.
- View available profile details, avatar, bio, and public links.
- Review public repository, follower, and following counts.
- Explore language distribution and development activity insights.

### Profile Comparison

- Compare two public GitHub profiles side by side.
- Review repository and profile statistics.
- Compare available language and developer insights.

### Repository Explorer

- Browse a developer's public repositories.
- Search repositories and filter by programming language.
- Sort repositories using supported metadata.
- Open a repository for a detailed project view.

### Repository Workspace

| Section | Description |
|---|---|
| **Overview** | Repository details, key metadata, and README preview. |
| **Code Explorer** | Browse folders, select files, and inspect source code. |
| **Live Preview** | Preview supported React/UI components in an isolated browser environment. |
| **README** | Read rendered Markdown and request an AI-assisted summary. |
| **Analysis** | Review the repository purpose, technologies, structure, and available findings. |
| **Architecture** | Explore generated system, folder, module, dependency, and other architecture views. |
| **Activity** | Review available commit and development-activity information. |
| **Repository Chat** | Ask questions about repository content available to the indexing and retrieval system. |

Additional workspace actions include supported file, folder, and repository downloads.

### Architecture and Dependency Insights

DevDNA can generate views such as:

- System View
- Folder View
- Module View
- Dependency View
- Data Flow View
- Request Flow View
- File View
- Feature View
- Infrastructure View
- Security View
- AI View
- Change Impact View

The available results depend on the repository files that can be retrieved and analyzed. These are static-analysis views based on detected source relationships; they are not guaranteed runtime traces.

### AI-Assisted Features

- Generate README summaries using Google Gemini.
- Ask repository-related questions through the repository chat.
- Use indexed repository content as context for supported questions.

AI responses may be incomplete or inaccurate. Verify important technical conclusions against the repository source.

## Application Workflow

1. Enter a public GitHub username.
2. DevDNA retrieves available profile and repository information.
3. Explore profile statistics, languages, and activity.
4. Select a repository to open its workspace.
5. Inspect source files, README content, architecture, and activity.
6. Use repository chat and AI-assisted summaries where configured and supported.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, JavaScript |
| Styling | Tailwind CSS |
| Routing | React Router |
| Icons | Lucide React |
| Architecture visualization | React Flow |
| Backend | Node.js, Express |
| Database | MongoDB, Mongoose |
| Developer/repository data | GitHub REST API |
| AI features | Google Gemini API |
| Deployment | Render (current public deployment) |

Exact dependency versions are defined in the project's `package.json` files and lockfiles.

## Project Structure

The application is separated into frontend and backend projects. The following is a high-level guide; the checked-out source tree is the authoritative reference for exact files and modules.

```text
DevDNA/
├── frontend/
│   ├── src/
│   │   ├── components/       # Reusable interface components
│   │   ├── pages/            # Route-level pages
│   │   └── lib/              # API clients and frontend utilities
│   └── package.json
│
├── backend/
│   ├── controllers/          # Request handlers
│   ├── routes/               # API route definitions
│   ├── services/             # GitHub, database, analysis, and AI services
│   ├── models/               # MongoDB/Mongoose models
│   ├── utils/                # Shared backend utilities
│   └── package.json
│
├── docs/                     # Project documentation
├── package.json              # Root scripts, if configured
└── README.md
```

## Getting Started

### Prerequisites

Install the following:

- [Node.js](https://nodejs.org/) and npm
- [MongoDB](https://www.mongodb.com/) (local instance or MongoDB Atlas)
- A GitHub Personal Access Token for authenticated GitHub API requests
- A Google Gemini API key for AI-assisted features

### 1. Clone the repository

Replace the placeholder with the Git URL of your repository:

```bash
git clone <YOUR_REPOSITORY_URL>
cd DevDNA
```

### 2. Install dependencies

From the project root:

```bash
npm --prefix backend install
npm --prefix frontend install
```

If the repository defines root-level installation scripts or a workspace configuration, follow the commands in its `package.json` instead.

### 3. Configure environment variables

Create `backend/.env` and add the variables required by your backend configuration. See [Environment Variables](#environment-variables).

### 4. Start the application

If the root `package.json` provides the scripts below, run the backend and frontend in separate terminals from the project root.

**Terminal 1 — Backend**

```bash
npm run dev:backend
```

**Terminal 2 — Frontend**

```bash
npm run dev:frontend
```

The development defaults previously used by the project are `http://localhost:5000` for the backend and `http://localhost:5173` for the frontend. Confirm the active ports in the current server and Vite configuration.

## Environment Variables

Example `backend/.env` configuration:

```dotenv
PORT=5000
MONGO_URI=your_mongodb_connection_string
GITHUB_TOKEN=your_github_personal_access_token
GEMINI_API_KEY=your_google_gemini_api_key
CLIENT_ORIGIN=http://localhost:5173
```

| Variable | Purpose |
|---|---|
| `PORT` | Port on which the Express server listens. |
| `MONGO_URI` | MongoDB connection string. |
| `GITHUB_TOKEN` | Server-side token used for authenticated GitHub API requests. |
| `GEMINI_API_KEY` | Server-side key for Gemini-powered features. |
| `CLIENT_ORIGIN` | Allowed frontend origin for CORS, if used by the backend configuration. |
| `GITHUB_WEBHOOK_SECRET` | HMAC secret for the `/api/webhooks/github` endpoint. Push events are rejected when this is unset. |
| `REPO_SYNC_INTERVAL_HOURS` | Full branch synchronization interval. Default `24`. |
| `REPO_ACTIVE_WINDOW_DAYS` | Repositories opened within this window are scheduled for background sync. Default `30`. |
| `REPO_OPEN_CHECK_MINUTES` | Minimum interval between on-open branch HEAD checks. Default `15`. |
| `GITHUB_SYNC_POLL_MS` | How often the durable scheduler scans for due work. Default `900000` (15 minutes). |
| `SYNC_SCHEDULER_BATCH`, `SYNC_MAX_ATTEMPTS`, `SYNC_JOB_LOCK_MS`, `SYNC_BRANCH_LOCK_MS` | Background queue tuning. Safe defaults are applied when omitted. |

**Important:** Check `backend/.env.example` and the backend's environment validation for the exact variables required by the current code. Add any additional required values there. Never commit `.env` files or expose server-side secrets through frontend variables.

## Available Scripts

The following commands have been used by the project. Confirm that they exist in the current root and backend `package.json` files before running them.

| Command | Purpose |
|---|---|
| `npm run dev:backend` | Start the backend in development mode. |
| `npm run dev:frontend` | Start the Vite frontend in development mode. |
| `npm run build:frontend` | Create a production frontend build. |
| `npm --prefix backend test` | Run backend tests. |

## Deployment

The current public deployment is hosted on Render:

**https://devdna-r9c6.onrender.com**

Backend API URLs (the frontend tries them in this order and falls back to the next one when a backend is unreachable or returns a 502/503/504 response):

- Local development: http://localhost:5000 (used automatically when the frontend runs on localhost)
- Primary: https://devdna-vjy0.onrender.com
- Fallback (previous backend, kept): https://devdna-1.onrender.com
- Fallback (old backend, kept): https://devdna.onrender.com

For a new or updated deployment:

1. Connect the Git repository to Render.
2. Configure the backend as a Node.js web service using the production start command defined by the backend package scripts.
3. Configure the frontend according to the existing Render configuration (static site or the project's configured frontend service).
4. Add the required environment variables in Render's environment settings.
5. Set the frontend API base URL to the deployed backend URL using the configuration already supported by the frontend.
6. Configure backend CORS to allow the deployed frontend origin.
7. Deploy both services and inspect their build and runtime logs.
8. Test the live application, including direct navigation and page refreshes on supported routes.

A successful build alone does not confirm a healthy deployment. Verify the deployed site in a browser and check both frontend and backend logs for runtime errors.

## Data, Caching, and API Usage

GitHub is the source for public profile and repository information. MongoDB is used for application storage and caching to reduce repeated upstream requests.

Depending on the endpoint and current backend implementation, the data layer may use:

- Cached responses for repeat visits.
- ETag and `Last-Modified` conditional requests.
- Reuse of cached responses when GitHub returns `304 Not Modified`.
- Background refresh and incremental repository processing where supported.
- Rate-limit-aware request handling.

### Repository synchronization

Repository pages are cache-first. A valid MongoDB snapshot is returned immediately, and a durable background job refreshes it. Each tracked branch keeps its own commit SHA, last check, last successful sync, next sync time and status. The scheduler synchronizes active branches about every 24 hours; opening a repository also queues a throttled (default 15 minute) branch HEAD check so changes are detected sooner without calling GitHub on every page render.

When a branch advances, source blobs already present in the previous snapshot are reused by content SHA. Only new or changed blobs are downloaded. The new snapshot is assembled and validated before it becomes active; if synchronization fails, the previous snapshot and commit SHA remain published. GitHub compare responses are treated as advisory only: a recursive tree for the target commit is always the authoritative file list, and truncated or diverged comparisons trigger a safe full-tree rebuild.

Freshness is tracked per resource — repository metadata, source snapshot, commit activity, and branch list each keep their own last-successful-sync time, status, and error. The repository page's top-level status ("Up to date", "Updating", "Partially updated", "Cached data", "Update failed") is a rollup of all four and is only "Up to date" when every resource is current; the Activity section reports its own status independently.

The scheduler selects repositories accessed within `REPO_ACTIVE_WINDOW_DAYS` and stores the schedule in MongoDB. Pending jobs survive restarts, and unique job keys plus expiring branch leases prevent concurrent duplicate work across processes.

Push webhooks are supported for repositories where an administrator has configured a webhook with `GITHUB_WEBHOOK_SECRET`. Delivery IDs are stored for idempotency. Webhook payloads only trigger a verified GitHub synchronization; they are never used as repository content.

This deployment has no end-user GitHub authentication, so private repository data is not served from the shared cache.

Cached data is not necessarily the latest data. When GitHub is unavailable or rate limited, the application may need to show the last successfully stored response. Data freshness depends on endpoint behavior, refresh scheduling, API limits, and network availability; instant updates cannot be guaranteed for every public profile or repository.

## Security

- Keep GitHub tokens, Gemini API keys, and database credentials on the backend.
- Add `.env` files to `.gitignore`.
- Never commit real credentials or access tokens.
- Never log authorization headers or secret values.
- Validate incoming requests and restrict CORS to trusted origins in production.
- Treat repository source code and README content as untrusted input when rendering, analyzing, or sending content to AI services.
- Review token permissions and use only the scopes required by the application.

If a secret is accidentally committed or exposed, revoke or rotate it immediately and update the deployment environment.

## Limitations

- DevDNA focuses on public GitHub information available through the configured API access and permissions.
- GitHub rate limits, network conditions, and service availability can delay data refreshes.
- Live Preview supports only components compatible with its isolated preview environment. Components requiring unavailable secrets, backend services, browser capabilities, or unsupported dependencies may not render fully.
- Architecture diagrams are generated from static repository analysis and should not be treated as guaranteed runtime execution maps.
- Repository chat and AI summaries depend on retrieved/indexed content and Gemini availability. Responses can be incomplete or incorrect.
- Large repositories may require selective file analysis or indexing limits.

## Contributing

Contributions, bug reports, and suggestions are welcome.

1. Fork the repository.
2. Create a focused branch for your change.
3. Follow the existing JavaScript and Tailwind CSS conventions.
4. Keep changes scoped and preserve existing API contracts unless the change requires otherwise.
5. Run relevant tests and the production frontend build.
6. Open a pull request describing the change and the verification performed.

When reporting a bug, include reproduction steps, expected behavior, actual behavior, and sanitized logs. Do not include API keys, access tokens, private user data, or database credentials.

---

<p align="center">
  <strong>DevDNA</strong><br />
  Explore profiles. Discover repositories. Understand the code.
</p>
