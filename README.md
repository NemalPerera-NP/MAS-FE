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

The live dashboard includes occupancy arrivals, departures and transfers; outdoor temperature and humidity; shared power limits; equipment faults; telemetry replay; paused physical-temperature and comfort-target edits; and adjustable playback speed. Applied and rejected interventions are shown in the current run's queue. The agent view includes readable messages and bargaining outcomes. Room history overlays effective targets, occupancy, stages, power and recorded diagnostic/negotiation events. Experiment results include comparative metrics and disturbance/stage visualizations.

Run the frontend component checks with `npm test`.

The build reads `VITE_API_URL` from the shell, `.env`, or `.env.local` (shell value takes precedence). Vercel builds should define it in Project Settings → Environment Variables as the public HTTPS API base URL, for example `https://your-api.example.com`. Production builds fail if that value is missing. It is embedded in the public JavaScript bundle, so only use this variable for a public URL. Never place backend credentials or other secrets in frontend environment variables.

## Deploy on Vercel

Import this folder as the Vercel project root. The included `vercel.json` runs `npm run build` and publishes `dist/`. Set `VITE_API_URL` for Preview and Production deployments to the appropriate backend URL. After deployment, set the backend `CORS_ORIGINS` to the exact Vercel site origin.

Vercel hosts only the static frontend. Run FastAPI and the SPADE worker as long-running backend services, with MongoDB Atlas configured through backend environment variables. This deployment supports one shared simulation with one API process and one SPADE worker; the evaluator key grants control of that shared run. Ask the operator for the evaluator key and enter it when prompted. The page keeps the key in memory, so reloading requires entering it again. The dashboard uses the API’s public HTTPS address in hosted deployments.

## Using the redesigned workspace

**Live building** is the primary workspace. Choose a building situation or a suggested guide, review its description, then select **Start new run**. This resets the one shared building run. **Next 5 minutes** commits one simulation interval; **Run automatically** repeats intervals at the selected playback delay.

Rooms are grouped using the backend building configuration. Each room shows actual/planned occupancy, comfort against its effective targets, actual equipment setting, requested/approved settings, and its latest recorded decision. Selecting a room updates the explanation and aligned temperature, occupancy, stage and building-power history. FAN is circulation with no mechanical heating or cooling, while still using electricity.

Use the quick actions or expand **Try a change in the building** to edit people, power, weather, equipment health, physical temperature, or occupied comfort targets without leaving the live workspace. Occupancy presets set the room total. An inline preview explains over-design occupancy. Changes appear as queued until the next interval commits them; rejected outcomes and request details remain inspectable in the queue. Only entered environment fields are submitted. Physical-temperature changes require paused playback.

The MAS feature monitor uses backend evidence classifications. Selecting a feature filters the recorded timeline and exposes source/parent links. Communication, coordination, and negotiation are distinct; an observed negotiation is not necessarily a successful agreement. Butterfly-like propagation requires matched physical trials. Emergence remains under evaluation under the current backend assessment.

**Compare strategies** explains trial duration, controller outcomes, discomfort measures and collective stage timelines. **Agent evidence** groups negotiation conversations and retains message commands, payloads and processing statuses. **Advanced & export** contains sensor-observation edits, replay and JSON export. Sensor edits change observations rather than physical room temperatures.

Connection failures show a persistent explanation, preserve and identify last-known readings when present, and disable service-dependent actions. Retry reconnects without reloading the page. Authentication and public API configuration retain the existing evaluator-key flow.

### Frontend verification

Run `npm test` and `npm run build`. The component suite covers newest-action selection, effective-target comfort classification, evidence status rendering, conversation grouping, and escaped causal records as well as existing components and authentication.

The redesign was browser-checked at desktop and 390px mobile widths. With MongoDB unavailable on the connected backend, populated room selection, FAN details, occupancy preview, queued/applied changes, conversations and result rendering were checked against a temporary, explicitly labelled UI fixture server. Those checks establish frontend behaviour, not live SPADE negotiation, database persistence or scientific experiment outcomes. Complete the same workflow against the connected runtime before claiming end-to-end MAS validation.

A later live backend repair made `MONGODB_OPERATION_TIMEOUT_MS` configurable (30 seconds by default) and reduced feature-query payloads. Follow-up checks verified all four health/history/evidence endpoints against Atlas and advanced the existing run by one genuine MAS interval in the browser. See the backend verification notes for the exact scope; full comparison experiments remain separate validation work.

### Dashboard verification update

The Agents & connections tab explains the configured agent roles and supported routes. The live view distinguishes MAS commits, backup intervals and failed intervals; feature badges describe historical evidence. Environment/fault changes can be scheduled at a future simulated minute, with the accepted step and first visible result reported after saving. Temporary visits use five-minute multiples. Current readings refresh independently of recorded history, and Agent evidence groups message delivery states with explicit loading coverage.

Backend and agent terminal logs are available through `HVAC_MAS_SYS/scripts/dev.sh`; see the backend README for log event names. Historical exports retain previous fallback intervals; the update does not rewrite old run data.
