
# Deploying Pixie AI to Netlify

This folder is pre-configured with `netlify.toml` and `netlify/functions/api.ts` so both the React/Vite frontend (`dist/`) and the Express `/api/*` backend deploy together on Netlify.

## Option A — GitHub → Netlify (Recommended)
1. Push this repository to GitHub (`.env` is gitignored so your API key stays safe).
2. In Netlify, choose **Add new site → Import an existing project** and pick the repo.
   - Build command: `npm run build` (auto-detected from `netlify.toml`)
   - Publish directory: `dist`
   - Functions directory: `netlify/functions`
3. Under **Site configuration → Environment variables**, add:
   - `GEMINI_API_KEY` = your Google Gemini API key *(optional — users can also add a key in-app)*
4. Click **Deploy site**.

## Option B — Netlify CLI (direct from this folder)
```bash
npm install -g netlify-cli
netlify login
netlify init
netlify env:set GEMINI_API_KEY "your_key_here"
netlify deploy --prod
```

## Notes for Serverless
- Uploaded files and exports (`.xlsx`, `.docx`, `.pptx`, `.pdf`, `.csv`, `.json`, `.sql`, `.md`, `.html`, `.zip`) are configured as binary MIME types in `netlify/functions/api.ts`.
- Read-only filesystem paths on Netlify Functions safely fall back to `/tmp` for Tesseract cache and sample assets.
- **Limit:** Free-tier Netlify Functions have a ~6 MB request/response payload cap and ~10s execution timeout (26s on Pro); for very large multi-image OCR jobs, configure `GEMINI_API_KEY` for faster cloud vision extraction.
- **Python AI Studio (`python/pixie_python_studio.py`):** Requires a Python 3 runtime with `pip install -r python/requirements.txt` (`pillow`, `numpy`, `matplotlib`, `scikit-learn`, `vaderSentiment`). Standard Netlify Node.js Functions do not include Python, so the Python NLP & PNG Poster Studio automatically disables itself with a clear message on Netlify while running at full speed locally or on Docker/Render/Railway.
