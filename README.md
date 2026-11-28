



DevDNA is a web app that takes a GitHub username, analyzes their repositories using the GitHub REST API, and shows their top programming skill and developer type (Frontend, Backend, or Full Stack) in a simple profile card.



link - https://devdna-r9c6.onrender.com/

## Run locally

The frontend and backend run as separate services during local development.

1. Copy `backend/.env.example` to `backend/.env` and supply your MongoDB URI and GitHub token.
2. In one terminal, run `npm run dev:backend` from the project root.
3. In a second terminal, run `npm run dev:frontend` from the project root.
4. Open `http://localhost:5173`.

When the UI is opened on `localhost`, it always calls the local backend at
`http://localhost:5000`. When deployed, it uses `VITE_API_BASE_URL`, which is
configured in `render.yaml` to call the Render backend.

## Data engine

MongoDB is required in production. GitHub profiles and complete paginated repository
metadata use a 12-hour cache with ETag revalidation; stale data is returned while a
single background refresh runs. Opening a repository queues a bounded, commit-scoped
source snapshot in MongoDB GridFS. Architecture analysis and repository chat use that
local snapshot and never fetch source code per chat question.

Set `MONGO_URI` to a persistent MongoDB deployment on Render. GridFS is the persistent
object store, so source snapshots do not depend on Render's ephemeral filesystem.
