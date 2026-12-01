DevDNA
Explore GitHub profiles. Understand repositories. Get closer to the code.

DevDNA is a GitHub exploration and repository-insight platform. Search for a public GitHub developer, review their profile and development activity, compare developers, and open repositories to explore their files, architecture, technologies and code. AI-assisted features help summarize README files and answer questions about repository contents.
Live application: https://devdna-r9c6.onrender.com
Project status: Active development

Contents
- Overview
- Features
- How DevDNA works
- Technology stack
- Architecture
- Getting started
- Environment configuration
- Run locally
- Testing and production build
- Deployment
- Data freshness and API usage
- Security
- Known limitations
- Contributing
- License
Overview
GitHub contains a large amount of information about a developer and their work, but understanding that information often means moving between profile pages, repositories, files and commit histories. DevDNA brings these views together in one workspace.

A typical journey looks like this:
1. Search for a GitHub username.
2. Review the developer's public profile, repository statistics, languages and activity.
3. Compare the developer with another public GitHub profile, when needed.
4. Open a repository and explore its README, folders, source files and project structure.
5. Review static architecture and dependency insights.
6. Ask repository-related questions using the AI chat, where repository context has been indexed and is available.
DevDNA is intended for exploring public GitHub information. Access to private repositories or private account data is not implied.
Features
1. GitHub profile dashboard
- Search for public GitHub users by username.
- View profile details, avatar, bio and available public links.
- Review public repository, follower and following counts.
- View language distribution and developer activity summaries.
- Browse repositories from the developer dashboard.
2. Profile comparison
- Compare two GitHub profiles side by side.
- Review key profile statistics and developer information.
- Compare language and repository-related insights in one view.
3. Repository explorer
- Browse a developer's public repositories.
- Search and filter repositories by available metadata, including language.
- Sort repository results using supported repository fields.
- Open a repository workspace for deeper inspection.
4. Repository workspace
The repository workspace brings several project-inspection tools together:
Area	What it provides
Overview	Repository information, README preview and key metadata.
Code explorer	Folder tree, file selection and source-code viewing.
Live preview	An isolated preview of supported React/UI components, with refresh and fullscreen controls. Support depends on the repository's dependencies and runtime requirements.
README tools	Rendered README content and an AI-assisted summary.
Analysis	A structured summary of the repository's purpose, technologies, files and available technical findings.
Architecture	Repository structure and static dependency views generated from analyzed source files.
Activity	Available commit and development-activity information.
Repository chat	Ask questions about repository content available to the indexing and retrieval pipeline.


File and repository download actions are available in supported parts of the workspace.
5. Architecture and dependency insights
DevDNA analyzes repository files to identify project areas and relationships between files. Available views include system, folder, module, dependency, data-flow, request-flow, file, feature, infrastructure, security, AI and change-impact views, depending on the repository data and analyzer support.

Important: These diagrams are based on static repository analysis and detected source relationships. They should not be interpreted as guaranteed runtime traces or proof of the order in which a production application executes requests.
6. AI-assisted repository tools
- Summarize README content using Google Gemini.
- Ask questions about a repository through the repository chat.
- Use retrieved repository context to ground answers when the relevant files have been indexed.
AI results depend on the quality, size and availability of repository data and the configured Gemini model/API access. They should be checked against the source code for important decisions.
How DevDNA works
At a high level, DevDNA follows this flow:
Browser
  |
  v
React + Vite frontend
  |
  v
Express API
  |                     \
  v                      v
GitHub REST API       MongoDB
  |                      |
  +---- profile and -----+
        repository data

Repository files
  |
  v
Analysis / indexing
  |
  +----> Architecture and dependency views
  |
  +----> Repository chat context
  |
  +----> README summary through Google Gemini
The frontend communicates with the backend. The backend retrieves GitHub information, uses MongoDB for persisted application data and caching, and coordinates repository analysis and AI-assisted functionality.
Technology stack
Layer	Technologies
Frontend	React, Vite, JavaScript
Styling	Tailwind CSS
Routing and interface	React Router, Lucide icons
Architecture visualization	React Flow
Backend	Node.js, Express
Database	MongoDB, Mongoose
GitHub integration	GitHub REST API
AI features	Google Gemini API
Deployment	Render (current public deployment)


The exact package versions are defined by the project's package manifests and lockfiles.
Architecture
The repository is organized into separate frontend and backend applications. The following is a high-level guide; use the current source tree as the authority for exact filenames and module boundaries.
DevDNA/
├── frontend/
│   └── React + Vite application
│       ├── src/components/   Reusable UI components
│       ├── src/pages/        Route-level pages
│       └── src/lib/          Frontend API and helper modules
│
├── backend/
│   ├── controllers/          HTTP request handlers
│   ├── routes/               API route definitions
│   ├── services/              GitHub, storage, analysis and AI services
│   ├── models/                MongoDB/Mongoose models
│   └── utils/                 Shared backend utilities
│
├── docs/                      Project documentation
└── README.md
Getting started
Prerequisites
Install the following before running DevDNA locally:
- Node.js version supported by the project's package manifests.
- npm.
- A MongoDB database (local MongoDB or MongoDB Atlas).
- A GitHub Personal Access Token for authenticated GitHub API requests.
- A Google Gemini API key for AI-assisted features.
1. Clone the repository
Replace the placeholder with the Git URL for your DevDNA repository:
git clone <YOUR_DEVDNA_REPOSITORY_URL>
cd DevDNA
2. Install dependencies
From the project root:
npm --prefix backend install
npm --prefix frontend install
3. Configure environment variables
Create backend/.env and add the configuration described below. Do not commit this file.
4. Start the applications
Open two terminals at the project root.

Terminal 1 — Backend
npm run dev:backend
Terminal 2 — Frontend
npm run dev:frontend
The backend has previously been run on http://localhost:5000 and the Vite frontend on http://localhost:5173. If your local configuration uses different ports, follow the values in the current server and Vite configuration.
Environment configuration
Create backend/.env using the variables expected by the backend configuration. The following names are used by the DevDNA setup described in this project:
PORT=5000
MONGO_URI=your_mongodb_connection_string
GITHUB_TOKEN=your_github_personal_access_token
GEMINI_API_KEY=your_google_gemini_api_key
CLIENT_ORIGIN=http://localhost:5173
Variable	Purpose
PORT	Port used by the Express server, if configurable.
MONGO_URI	MongoDB connection string.
GITHUB_TOKEN	Server-side token for authenticated GitHub API requests.
GEMINI_API_KEY	Server-side key for Gemini-powered features.
CLIENT_ORIGIN	Allowed frontend origin for CORS configuration.


Check the backend's environment validation and .env.example before deployment. If the current code uses additional variables, configure those as well. Never place GITHUB_TOKEN, GEMINI_API_KEY or MongoDB credentials in frontend environment variables.
Testing and production build
Run the backend test suite:
npm --prefix backend test
Build the frontend:
npm run build:frontend
Before merging or deploying, also verify the main user flows manually:
- Search a GitHub username and open its dashboard.
- Open the repository explorer and filter repositories.
- Open a repository, navigate folders and view source files.
- Test supported live previews.
- Test README rendering and Gemini summarization.
- Test architecture and analysis views.
- Test repository chat and conversation history.
- Test profile comparison.
- Check browser console and backend logs for errors.
Only report tests as passing when they have actually been run successfully in the current environment.
Deployment
DevDNA is currently deployed on Render:

https://devdna-r9c6.onrender.com

For a production deployment:
1. Connect the repository to the deployment provider.
2. Configure the backend as a Node.js web service using the project's existing start command.
3. Configure the frontend as a static site or use the existing deployment configuration in the repository.
4. Set the production MongoDB connection string, GitHub token, Gemini API key and allowed frontend origin in the provider's environment settings.
5. Configure the frontend's API base URL to point to the deployed backend, using the variable or configuration mechanism already defined in frontend/src/lib/githubApi.js and the Vite setup.
6. Ensure CORS allows the deployed frontend origin.
7. Build and deploy the frontend and backend.
8. Test direct navigation and page refreshes on all supported routes, GitHub requests, AI features and repository previews.
Do not assume a deployment is healthy because the build succeeds. Verify the deployed application in a browser and inspect provider logs for runtime errors.
Data freshness and API usage
DevDNA uses GitHub as the source for public profile and repository information. MongoDB is used for persisted data and caching to reduce repeated upstream requests.

Depending on the resource and current backend implementation, freshness mechanisms may include:
- Cached responses for repeat visits.
- Conditional requests using ETags or Last-Modified metadata.
- Reuse of unchanged responses when GitHub returns 304 Not Modified.
- Background refresh and incremental repository processing where supported.
- Rate-limit-aware request handling.
A cached response is not automatically current. The application should distinguish fresh data from cached or stale data when the latest GitHub response cannot be obtained. GitHub API limits and endpoint-specific behavior determine how quickly changes can be detected; DevDNA cannot guarantee instant updates for every public profile or repository.
Security
- Keep GitHub, Gemini and database credentials on the backend.
- Add .env files to .gitignore.
- Never commit real API keys, access tokens or database passwords.
- Do not log authorization headers or secret values.
- Validate and limit incoming API requests.
- Restrict CORS to the intended frontend origins in production.
- Treat repository source code and README content as untrusted input when rendering, analyzing or passing it to AI services.
- Review permissions and token scopes before deployment.
If a secret is accidentally committed or shared, revoke or rotate it immediately and replace it in the deployment environment.
Known limitations
- Only public GitHub information accessible to the configured token and API permissions can be retrieved.
- GitHub rate limits, service availability and network conditions can delay refreshes.
- Live Preview support depends on the selected component, its package dependencies, environment variables and browser runtime requirements. Not every repository component can run safely or completely in an isolated preview.
- Architecture diagrams are static analysis outputs; they do not automatically represent runtime execution or distributed production infrastructure.
- Repository chat and AI summaries depend on successfully retrieved/indexed content and Gemini API availability. AI output can be incomplete or incorrect and should be verified against source files.
- Very large repositories may require limits or selective indexing to control processing time and storage.
Contributing
Contributions, bug reports and suggestions are welcome.
1. Fork the repository.
2. Create a focused branch for your change.
3. Keep changes scoped and follow the existing JavaScript and Tailwind conventions.
4. Preserve existing API contracts and application behavior unless the change explicitly requires an update.
5. Run relevant tests and the production frontend build.
6. Open a pull request describing the change, motivation and verification performed.
For bugs, include reproduction steps, expected behavior, actual behavior and relevant sanitized logs. Never include API keys, tokens or private user data in an issue.
