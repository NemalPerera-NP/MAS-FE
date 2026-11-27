# HVAC Control Lab frontend

This is the standalone static HTML, CSS, and JavaScript dashboard for the HVAC multi-agent system. It is built into `dist/` and calls the FastAPI backend over HTTP. The dashboard shows live state by polling the API every three seconds; actions and experiments run on the backend and its SPADE worker.

## Configure and run locally

```sh
cp .env.example .env
# Keep VITE_API_URL=http://127.0.0.1:8000 for a local backend.
npm run build
python3 -m http.server 5173 --directory dist
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Start the backend API and SPADE worker using [`../HVAC_MAS_SYS/README.md`](../HVAC_MAS_SYS/README.md). Its `CORS_ORIGINS` must include `http://127.0.0.1:5173` (and `http://localhost:5173` if using that hostname).

The build reads `VITE_API_URL` from the shell, `.env`, or `.env.local` (shell value takes precedence). Vercel builds should define it in Project Settings → Environment Variables as the public HTTPS API base URL, for example `https://your-api.example.com`. Production builds fail if that value is missing. It is embedded in the public JavaScript bundle, so only use this variable for a public URL. Never place backend credentials or other secrets in frontend environment variables.

## Deploy on Vercel

Import this folder as the Vercel project root. The included `vercel.json` runs `npm run build` and publishes `dist/`. Set `VITE_API_URL` for Preview and Production deployments to the appropriate backend URL. After deployment, set the backend `CORS_ORIGINS` to the exact Vercel site origin.

Vercel hosts only the static frontend. Run FastAPI and the SPADE worker as long-running backend services, with MongoDB Atlas configured through backend environment variables. This deployment supports one shared simulation with one API process and one SPADE worker; it does not provide visitor-specific sessions or authentication.
